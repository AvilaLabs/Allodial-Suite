// Allodial PDF as Drive opens it: it shows a file, takes over what is changed, saves it, and puts it together with what
// another computer saved.
'use strict';

(() => {
const { ui, Trouble } = Pdf, { button, tool, menu, mark, dialog, toast, popup, closePopup, K } = ui, TEXTUAL = Pdf.kinds.TEXTUAL;
const same = (a, b) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));
Pdf.inApp = () => typeof Phone !== 'undefined' && !!Phone; // the app has no viewer of its own that could take over
const stored = () => { try { return JSON.parse(localStorage.getItem('pdf')) || {}; } catch { return {}; } };

// ---- files with a password -------------------------------------------------------------------------------------------------------------

/** The field for a password. `open` gives what went wrong, or nothing. The field isn't part of a form, says that it holds a code for once,
 *  and is emptied before it goes away, so that no browser offers to remember what was in it. */
function passwordField(open) {
  const say = h('p', { class: 'alpdf-wrong', role: 'alert' }), input = h('input', { type: 'password', class: 'alpdf-line', 'aria-label': 'Password', autocomplete: 'one-time-code', autocapitalize: 'off', spellcheck: 'false' });
  const see = button('Show', () => { const on = input.type === 'password'; input.type = on ? 'text' : 'password'; see.textContent = on ? 'Hide' : 'Show'; see.setAttribute('aria-label', on ? 'Hide the password' : 'Show the password'); input.focus(); }, 'alpdf-text', { 'aria-label': 'Show the password' });
  const go = async () => {
    if (yes.disabled) return; if (!input.value) { say.textContent = 'Type the password first.'; input.focus(); return; }
    yes.disabled = true; say.textContent = ''; await Pdf.rest(); let wrong; try { wrong = await open(input.value); } finally { yes.disabled = false; }
    if (wrong) { say.textContent = wrong; input.focus(); input.select(); } else input.value = '';
  }, yes = button('Open', go, 'solid');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }); input.addEventListener('input', () => { say.textContent = ''; });
  return { el: h('div', { class: 'alpdf-password' }, h('div', {}, input, see, yes), say), input };
}
const WRONG = 'That password doesn’t open it. Capital letters count.';
const WISH = { print: 'printed', change: 'changed', copy: 'copied from', fill: 'filled in' };
/** "printed, changed or copied from" */
const wishes = (l) => l.map((k) => WISH[k]).join(', ').replace(/, ([^,]*)$/, ' or $1');

// ---- the bars above the pages ---------------------------------------------------------------------------------------------------

const GROUPS = { mark: ['highlight', 'underline', 'strike'], sign: ['tick', 'cross', 'dot'], shape: ['box', 'oval', 'line', 'arrow'] };
class Bars {
  constructor(app) {
    this.app = app; const edit = !app.readonly, key = (k) => Object.entries(Pdf.TOOL_KEYS).find(([, v]) => v === k)?.[0].toUpperCase(), last = { mark: 'highlight', sign: 'tick', shape: 'box', ...app.prefs.last }; this.last = last;
    const T = (k) => tool(k, `${Pdf.TOOL_NAMES[k]}${key(k) ? ` (${key(k)})` : ''}`, () => app.tools.choose(app.tools.kind === k && k !== 'select' ? 'select' : k), { 'data-tool': k, 'aria-pressed': 'false' });
    const G = (g, name) => { const main = T(last[g]), box = h('span', { class: 'alpdf-pair', 'data-group': g }, main, h('button', { type: 'button', class: 'alpdf-more', 'aria-label': `${name}, more kinds`, 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, GROUPS[g].map((k) => [Pdf.TOOL_NAMES[k], () => { last[g] = k; app.keepPrefs({ last }); box.replaceChild(T(k), box.firstChild); app.tools.choose(k); }, { icon: k, keys: key(k), on: last[g] === k }])) }, mark('down'))); return box; };
    this.page = h('input', { class: 'alpdf-page', inputmode: 'numeric', 'aria-label': 'Page', autocomplete: 'off' }); this.of = h('span', { class: 'alpdf-of' });
    this.page.addEventListener('focus', () => this.page.select()); this.page.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const s = this.page.value.trim(), { names } = app.view, i = names ? names.findIndex((n) => n.toLowerCase() === s.toLowerCase()) : -1; if (i >= 0) app.jump(i); else if (parseInt(s, 10) > 0) app.jump(parseInt(s, 10) - 1); app.view.el.focus({ preventScroll: true }); this.turned(); } else if (e.key === 'Escape') { app.view.el.focus({ preventScroll: true }); this.turned(); } if (!(e.ctrlKey || e.metaKey)) e.stopPropagation(); }); this.page.addEventListener('blur', () => this.turned());
    this.scale = h('button', { type: 'button', class: 'quiet alpdf-scale', 'aria-label': 'Size', 'aria-haspopup': 'menu', onclick: () => { const { view } = app; menu(this.scale, [['As wide as the window', () => view.zoomTo('width'), { on: view.zoom === 'width' }], ['The whole page', () => view.zoomTo('page'), { on: view.zoom === 'page' }], null, ...[0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((z) => [`${z * 100} %`, () => view.zoomTo(z), { on: view.zoom === z, keys: z === 1 ? 'Ctrl+0' : undefined }])]); } });
    this.panel = tool('panel', 'Pages, contents and notes', () => app.side.toggle(), { 'aria-pressed': 'false' });
    this.back = tool('undo', `Undo (${K('Ctrl+Z')})`, () => app.undo()); this.forth = tool('redo', `Redo (${K('Ctrl+Y')})`, () => app.redo());
    this.el = app.phone ? this.handBar(T, edit) : h('div', { class: 'alpdf-bar', role: 'toolbar', 'aria-label': 'Tools' },
      h('div', { class: 'alpdf-group' }, this.panel, h('span', { class: 'alpdf-where' }, this.page, this.of), h('span', { class: 'alpdf-zoom' }, tool('zoomout', `Smaller (${K('Ctrl+-')})`, () => app.view.zoomStep(-1)), this.scale, tool('zoomin', `Larger (${K('Ctrl++')})`, () => app.view.zoomStep(1)))),
      h('div', { class: 'alpdf-group alpdf-toolset' }, edit && [T('select'), G('mark', 'Highlight'), T('note'), T('text'), G('sign', 'Tick'), T('draw'), G('shape', 'Shapes'), T('picture'), T('black')]),
      h('div', { class: 'alpdf-group alpdf-end-group' }, edit && [this.back, this.forth], tool('search', `Find (${K('Ctrl+F')})`, () => app.search.show(app.search.el.hidden)), tool('more', 'More', (e) => this.more(e.currentTarget), { 'aria-haspopup': 'menu' })));
    this.props = h('div', { class: 'alpdf-props', role: 'toolbar', 'aria-label': 'How it looks', hidden: true }); this.notes = h('div', { class: 'alpdf-notices' });
    // The arrows go from button to button, so that Tab leaves the bar.
    this.el.addEventListener('keydown', (e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by || e.target.tagName !== 'BUTTON') return; const l = [...this.el.querySelectorAll('button:not(:disabled)')].filter((b) => b.offsetParent), i = l.indexOf(e.target); l[(i + by + l.length) % l.length]?.focus(); e.preventDefault(); e.stopPropagation(); });
  }
  // ---- on a phone in somebody's hand: one row below the pages, and what belongs to a tool in a row above that ----

  handBar(T, edit) {
    const { app } = this;
    this.pill = h('button', { type: 'button', class: 'alpdf-pill', 'aria-label': 'Go to a page', onclick: () => this.goTo() });
    this.plus = tool('add', 'Put on the page', (e) => this.handPut(e.currentTarget), { 'aria-haspopup': 'menu', 'aria-pressed': 'false' });
    return h('div', { class: 'alpdf-bar', role: 'toolbar', 'aria-label': 'Tools' }, this.panel, tool('search', 'Find', () => app.search.show(app.search.el.hidden)), edit && [T('highlight'), T('text'), T('draw'), this.plus, this.back], tool('more', 'More', (e) => this.more(e.currentTarget), { 'aria-haspopup': 'menu' }));
  }
  handPut(near) { menu(near, ['note', 'picture', null, 'tick', 'cross', 'dot', null, 'underline', 'strike', null, 'box', 'oval', 'line', 'arrow', null, 'black'].map((k) => k && [Pdf.TOOL_NAMES[k], () => this.app.tools.choose(k), { icon: k }])); }
  /** One round spot for the color where there is no room for all of them. */
  dye(all, now) { return h('button', { type: 'button', class: 'alpdf-tool alpdf-dot', 'aria-label': 'Color', 'aria-haspopup': 'true', style: `--c:${Pdf.cssOf(now)}`, onclick: (e) => popup(e.currentTarget, all, { kind: 'alpdf-dye', back: this.app.tools.write?.area || e.currentTarget }) }); }
  /** The number of the page shows while the pages move. */
  moved() { const { pill } = this; if (!pill) return; pill.classList.add('seen'); clearTimeout(this.fades); this.fades = setTimeout(() => pill.classList.remove('seen'), 1600); }
  goTo() {
    const { app } = this, n = app.view.sheets.length, input = h('input', { class: 'alpdf-line', inputmode: 'numeric', 'aria-label': 'Page', autocomplete: 'off', enterkeyhint: 'go' }), go = () => { const i = parseInt(input.value, 10); box.close(); if (i > 0) app.jump(Math.min(n, i) - 1); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    const box = dialog('Go to a page', h('div', { class: 'alpdf-goto' }, input, h('span', {}, `of ${n}`)), [button('Cancel', () => box.close()), button('Go', go, 'solid')], { back: app.view.el }); input.focus();
  }
  more(near) {
    const { app } = this, e = !app.readonly, fields = Pdf.fields(app.book.doc).filter((f) => ['text', 'choice', 'list', 'tick', 'radio'].includes(f.kind) && !f.fixed);
    menu(near, [app.phone && app.book.next.length > 0 && ['Redo', () => app.redo(), { icon: 'redo' }], ['Print', () => app.print(), { icon: 'print', keys: 'Ctrl+P' }], ['Save the pages as pictures', () => app.asPictures(), { icon: 'picture' }], ['Save the text', () => app.asText(), { icon: 'text' }], null,
      e && ['Turn this page', () => app.turnPage(app.view.at, 90), { icon: 'turn' }], e && ['Crop', () => app.tools.choose('crop'), { icon: 'crop' }], e && ['Put pages in', () => app.pickFiles((f) => app.insert(f, app.view.at + 1)), { icon: 'add' }], e && ['Divide the file', () => app.divide(), { icon: 'pages' }], e && ['Page numbers', () => app.numbers(), { icon: 'number' }], null,
      e && fields.length > 0 && ['Empty the form', () => app.do('Empty the form', (t) => { for (const f of fields) Pdf.setField(t, f, Pdf.emptyField(f)); return true; }), { about: 'All fields as they were at the start' }], e && fields.length > 0 && ['Make the answers part of the page', () => app.do('Make the answers part of the page', (t) => { Pdf.fixFields(t); return true; }, { ink: true }), { about: 'Nobody can change them any more' }], null,
      ['Hidden things', () => app.hiddenThings(), { icon: 'eye' }], e && ['Make it smaller', () => app.smaller(), { icon: 'small' }], ['Dark pages', () => app.dark(!app.prefs.dark), { icon: 'moon', on: !!app.prefs.dark }], null,
      !Pdf.inApp() && ['The browser’s own viewer', () => app.browserView()], ['About this file', () => app.about()]], { right: true });
  }
  zoomed() { this.scale.textContent = `${Math.round(this.app.view.scale * 100)} %`; }
  turned() { const { view } = this.app, n = view.sheets.length, name = view.names?.[view.at]; if (document.activeElement !== this.page) this.page.value = name || String(view.at + 1); this.of.textContent = name && name !== String(view.at + 1) ? `(${view.at + 1} of ${n})` : `of ${n}`; if (this.pill) { this.pill.textContent = `${view.at + 1} / ${n}`; this.pill.hidden = n < 2; } }
  side() { this.panel.setAttribute('aria-pressed', String(this.app.side.open)); }
  steps() { this.back.disabled = !this.app.book.past.length && !this.app.tools?.black.length; this.forth.disabled = !this.app.book.next.length; }
  selected() {}
  notice(text, ...more) { const n = h('div', { class: 'alpdf-notice', role: 'note' }, h('p', {}, text), more, tool('close', 'Close this', () => n.remove())); this.notes.append(n); return n; }
  /** What belongs to the tool, or to the mark that is chosen. */
  tool() {
    const { app } = this, t = app.tools, on = t.on, m = on?.m, kind = m ? m.kind : t.write ? 'text' : t.kind; this.steps();
    for (const b of this.el.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === t.kind));
    if (!this.el.querySelector(`[data-tool="${t.kind}"]`)) for (const [g, l] of Object.entries(GROUPS)) if (l.includes(t.kind)) { this.last[g] = t.kind; const box = this.el.querySelector(`[data-group=${g}]`); if (!box) continue; const b = box.firstChild; b.dataset.tool = t.kind; b.replaceChildren(mark(t.kind)); b.title = Pdf.TOOL_NAMES[t.kind]; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', 'true'); b.replaceWith(tool(t.kind, Pdf.TOOL_NAMES[t.kind], () => t.choose(t.kind === this.last[g] ? 'select' : this.last[g]), { 'data-tool': t.kind, 'aria-pressed': 'true' })); }
    const l = [], may = m ? t.may(m) : !app.readonly, st = t.write || t.style(kind), now = m ? { color: m.color?.length ? m.color : [0], width: m.d.dict('BS')?.num('W', 1) ?? 1.5, size: m.kind === 'text' ? Pdf.textStyle(m.d.get('DA')).size || 12 : null } : st;
    if (m?.kind === 'text') now.color = Pdf.textStyle(m.d.get('DA')).color;
    const set = (c, join) => { if (t.write) { t.write.set(c); if (!m) t.keepStyle('text', c); } else if (m) t.change(c, join); if (!m && !t.write) t.keepStyle(kind, c); else if (m && c.color) t.keepStyle(kind, c); this.tool(); };
    if (t.kind === 'black' && !m) { const n = t.black.length; l.push(h('span', { class: 'alpdf-tell' }, n ? `${Pdf.manyOf(n, 'place')} marked` : 'Pull a box over what should go, or mark text'), button('Find words', () => app.search.show()), n > 0 && button('Clear', () => { const had = t.black; t.black = []; for (const x of app.view.sheets) t.drawBlack(x); this.tool(); toast('Cleared', 'Undo', () => t.addBlack(had)); }), n > 0 && button('Black out', () => app.blackNow(), 'solid')); } else if (t.kind === 'crop' && !m) l.push(...(t.crop ? [button('Crop this page', () => app.crop(false), 'solid'), app.view.sheets.length > 1 && button('Crop all pages', () => app.crop(true)), !this.plus && button('Cancel', () => app.tools.choose('select'))] : [h('span', { class: 'alpdf-tell' }, 'Pull a box around what should stay. The rest is only hidden and stays in the file.')])); else if (kind !== 'select' && may) {
      if (!['picture', 'file', 'black', 'crop'].includes(kind)) { const eq = (a, b) => a && b && (a.length === b.length ? a.every((v, i) => Math.abs(v - b[i]) < 0.02) : a.length === 1 && b.every((v) => Math.abs(v - a[0]) < 0.02)); l.push(h('span', { class: 'alpdf-colors', role: 'radiogroup', 'aria-label': 'Color' }, Object.entries(Pdf.COLORS).map(([name, c]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(!!eq(now.color, c)), 'aria-label': name, title: name, style: `--c:${Pdf.cssOf(c)}`, onpointerdown: (e) => e.preventDefault(), onclick: () => { closePopup(); set({ color: c }); } })))); if (this.plus && (m || !TEXTUAL.has(kind))) l.push(this.dye(l.pop(), now.color)); }
      if (['draw', 'box', 'oval', 'line', 'arrow'].includes(kind)) l.push(ui.select([['1', 'Thin'], ['2', 'Medium'], ['4', 'Thick'], ['8', 'Very thick']].map(([v, n]) => [v, n]), ['1', '2', '4', '8'].reduce((a, b) => (Math.abs(b - now.width) < Math.abs(a - now.width) ? b : a)), (v) => set({ width: +v }), { 'aria-label': 'Thickness' }));
      if (kind === 'text') { const sizes = [6, 8, 9, 10, 11, 12, 14, 16, 18, 24, 32, 48]; if (!sizes.includes(now.size)) sizes.push(now.size); l.push(ui.select(sizes.sort((a, b) => a - b).map((v) => [String(v), `${+v.toFixed(1)} pt`]), String(now.size), (v) => set({ size: +v }), { 'aria-label': 'Size of the text' })); }
    }
    if (m && !t.write) { if (m.kind === 'text' && may) l.push(this.plus ? tool('text', 'Write', () => t.writeText(t.on)) : button('Write', () => t.writeText(t.on))); const say = m.text && m.kind !== 'text' ? 'Open the note' : m.replies ? 'Answers' : m.kind === 'text' ? 'Answer' : 'Add a note'; l.push(this.plus ? tool('note', say, () => t.card()) : button(say, () => t.card())); if (may) l.push(tool('drop', 'Delete (Del)', () => t.drop())); }
    if (this.plus) { this.plus.setAttribute('aria-pressed', String(t.kind !== 'select' && !this.el.querySelector(`[data-tool="${t.kind}"]`))); if (t.kind !== 'select' || on || t.write) l.push(!t.write && tool('undo', 'Undo', () => app.undo(), { class: 'alpdf-tool alpdf-undo' }), ['black', 'crop'].includes(t.kind) ? tool('close', 'Stop this', () => t.choose('select'), { class: 'alpdf-tool alpdf-done alpdf-stop' }) : tool('check', 'Done', () => app.handBack(), { class: 'alpdf-tool alpdf-done' })); }
    const had = this.props.contains(document.activeElement) && [...this.props.querySelectorAll('button, select')].indexOf(document.activeElement); this.props.replaceChildren(...l.filter(Boolean)); this.props.hidden = !this.props.childElementCount; if (had !== false) (this.props.querySelectorAll('button, select')[Math.max(0, had)] || app.view.el).focus({ preventScroll: true });
  }
}

// ---- one open file --------------------------------------------------------------------------------------------------------------------

class App {
  constructor(el, file, options) {
    this.file = file; this.name = options.name || ''; this.readonly = !!file.readonly; this.phone = Hand.on; this.prefs = stored(); this.last = this.base = this.lock = null; this.password = ''; this.dirty = this.failed = false;
    this.el = h('div', { class: `alpdf ${this.phone ? 'alpdf-hand' : ''}`, tabindex: '-1' }, h('p', { class: 'alpdf-none', role: 'status' }, 'Opening')); el.append(this.el);
  }
  async start() {
    const bytes = await this.file.read(); this.last = bytes;
    try { this.take(bytes); } catch (e) { if (e.kind === 'locked') { this.askFor(bytes); return; } this.broken(e); return; }
    await this.show();
  }
  /** A file with a password is opened into memory, and everything here works with that. What is in Drive stays as it is until something changes.
   *  `last` is what Drive has, and `base` is the same without a password. */
  take(bytes) { const { doc, lock } = Pdf.plain(bytes, this.password); if (!doc.pages.length) throw new Trouble('No page in this file can be read. It is damaged, or it isn’t a PDF.'); this.book = new Pdf.Book(doc); this.base = doc.whole; this.lock = lock && { ...lock, whole: bytes, plain: doc.whole }; }
  broken(e) { if (!(e instanceof Trouble)) console.warn(e); this.book = null; this.cant(e instanceof Trouble ? e : new Trouble('This file is damaged and can’t be shown here.')); }
  /** Asks as often as it takes. The password is only kept while the file is open. */
  askFor(bytes) {
    const field = passwordField(async (p) => {
      this.password = p; try { this.take(bytes); } catch (e) { this.password = ''; if (e.kind === 'locked') return WRONG; this.broken(e); return null; }
      field.input.value = ''; this.show().catch((e) => { console.error(e); this.cant(new Trouble('Something went wrong while this file was opened.')); }); return null;
    });
    this.el.replaceChildren(h('div', { class: 'alpdf-cant alpdf-locked' }, ui.mark('lock'), h('h2', {}, 'This PDF has a password'), h('p', {}, 'Whoever sent it to you can tell you. It is only used here, to open the file, and it isn’t kept.'), field.el, !Pdf.inApp() && button('The browser’s own viewer', () => this.browserView(), 'alpdf-text')));
    if (!document.activeElement || document.activeElement === document.body || this.el.contains(document.activeElement) || this.el.closest('dialog')?.contains(document.activeElement)) field.input.focus({ preventScroll: true });
  }
  /** What goes into Drive. If nothing is changed that is the file as it came, with its password. */
  asSaved(b) { return this.lock && b === this.lock.plain ? this.lock.whole : b; }
  bytes() { return this.asSaved(this.book.bytes()); }
  /** Whether something of the file is lost if it is saved: its password, or what its author asked for. */
  get guarded() { return !!this.lock && (this.lock.needed || this.lock.limits.length > 0); }
  /** Says it for as long as it is so. */
  bare(on) { if (!on) { this.saidBare?.remove(); this.saidBare = null; } else if (!this.saidBare?.isConnected && !this.toldBare) { this.toldBare = true; this.saidBare = this.bars.notice('This file has no password any more. Anybody who gets a copy of it can open it. The version with the password is under History.'); } }
  async show() {
    if (this.gone) return;
    this.engine = Pdf.engine(this.base); this.book.heard = (x) => this.heard(x); this.view = new Pdf.View(this); this.side = new Pdf.Side(this); this.tools = new Pdf.Tools(this); this.fill = new Pdf.Fill(this); this.search = new Pdf.Search(this); this.bars = new Bars(this);
    this.el.replaceChildren(this.bars.el, this.bars.notes, h('div', { class: 'alpdf-main' }, this.side.el, h('div', { class: 'alpdf-stage' }, this.view.el, this.bars.props, this.search.el)), (this.quietly = h('p', { class: 'alpdf-away', role: 'status' }))); this.dark(!!this.prefs.dark, true);
    if (this.phone) { this.el.prepend(this.search.el); this.el.append(this.bars.props, this.bars.el); this.el.querySelector('.alpdf-stage').append(this.bars.pill); this.view.el.addEventListener('scroll', () => this.bars.moved(), { passive: true }); }
    this.el.addEventListener('keydown', (e) => this.key(e));
    // After a button went away the keys belong to nobody, and then they still are for this file.
    this.onkey = (e) => { if (!this.el.contains(e.target) && e.target.contains?.(this.el)) this.key(e, true); }; document.addEventListener('keydown', this.onkey); this.oncopy = (e) => { if (!this.view.sel || !this.el.isConnected || document.activeElement?.closest?.('input, textarea')) return; if (!this.el.contains(document.activeElement) && document.activeElement !== document.body) return; e.preventDefault(); e.clipboardData.setData('text/plain', this.view.copied()); if (this.lock?.limits.includes('copy')) toast(this.copied); }; document.addEventListener('copy', this.oncopy);
    this.onpaste = (e) => { if (!this.el.contains(document.activeElement) || document.activeElement.closest('input, textarea') || this.readonly) return; const f = [...e.clipboardData.files].find((q) => q.type.startsWith('image/')), t = e.clipboardData.getData('text/plain'); if (f) { e.preventDefault(); this.placePicture(f); } else if (t.trim() && this.may()) { e.preventDefault(); const r = this.view.el.getBoundingClientRect(), p = this.view.place(r.left + r.width / 2, r.top + r.height / 2); if (p) { this.tools.writeText(null, { x: p.sheet, p, r: [p.x - 120, p.y - 20, p.x + 120, p.y + 20] }); this.tools.write.area.value = t.slice(0, 20000); this.tools.write.set({}); } } }; document.addEventListener('paste', this.onpaste);
    this.mark = this.keyOf(); const seen = this.prefs.seen?.[this.mark];
    // Drive shows the program in a window that still has to open.
    await new Promise((ok) => { const go = () => (this.view.el.clientWidth || this.gone ? ok() : requestAnimationFrame(go)); go(); }); if (this.gone) return;
    this.view.build(); if (seen) { const x = this.view.sheets[seen[0]]; if (x) { this.view.el.scrollTop = x.top + seen[1] * x.h * this.view.k; this.view.look(); } } this.ready_ = true;
    if (!document.activeElement || document.activeElement === document.body || this.el.closest('dialog')?.contains(document.activeElement)) this.view.el.focus({ preventScroll: true });
    this.tools.choose('select'); this.told();
  }
  /** What has to be said about this file, and only that. */
  told() {
    const { doc } = this.book, own = () => !Pdf.inApp() && button('The browser’s own viewer', () => this.browserView(), 'alpdf-text'), signed = Pdf.signatures(doc).filter((s) => !s.stamp); this.signed = signed.length > 0;
    if (Pdf.onlyXfa(doc)) this.bars.notice('This form is made in a way (XFA) that only a few programs can show. What you see here is the page for all the others.', own());
    if (signed.length) this.bars.notice(`This file is digitally signed${signed[0].by ? ` by ${signed[0].by}` : ''}. This program doesn’t check that.`);
    if (doc.repaired || this.lock?.damaged) this.bars.notice('This file is damaged. Everything that could still be read is shown.', own());
    if (!this.readonly && Pdf.fields(doc).some((f) => f.auto)) this.bars.notice('Some fields of this form are worked out by a script. Scripts in files aren’t run here, so please fill those in yourself.');
  }
  cant(e) { this.el.replaceChildren(h('div', { class: 'alpdf-cant' }, h('h2', {}, e.kind === 'sealed' ? 'This file is encrypted' : 'This file can’t be shown here'), h('p', {}, e.message), !Pdf.inApp() && h('p', {}, 'The browser may be able to. It shows the file as it is, and nothing leaves this computer.'), !Pdf.inApp() && button('Open it with the browser’s own viewer', () => this.browserView(), 'solid'))); }
  /** What the Back of a phone closes. True if there was something. */
  handBack() {
    const { tools: t, view, side, search } = this, own = this.el.querySelector('.alpdf-browser'); if (own) { own.querySelector('button').click(); return true; } if (!this.book || !t) return false;
    if (ui.isOpen()) closePopup(); else if (t.write) { t.write.done(); if (t.kind !== 'select') t.choose('select'); view.el.focus({ preventScroll: true }); } else if (document.activeElement?.classList.contains('alpdf-field')) this.fill.leave(); else if (side.open) { if (side.tab === 'pages' && side.chosen.size && this.phone) side.mark([]); else side.show(side.tab, false); } else if (!search.el.hidden) { search.show(false); view.select(null); } else return !!(t.on || t.crop || t.kind !== 'select' || view.sel) && t.key({ key: 'Escape' });
    return true;
  }
  async browserView() {
    if (this.book) { await this.save(); } const bytes = this.book ? this.bytes() : this.last, url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), box = h('div', { class: 'alpdf-browser' }, h('div', { class: 'alpdf-bar' }, button('Back', () => { box.remove(); URL.revokeObjectURL(url); (this.view?.el || this.el.querySelector('.alpdf-password input'))?.focus({ preventScroll: true }); }), h('p', { class: 'alpdf-hint' }, 'The browser’s own viewer. What you write in it isn’t kept in Drive.')), h('iframe', { src: url, title: this.file.name })); this.el.append(box); box.querySelector('button').focus();
  }

  // ---- changing ---------------------------------------------------------------------------------------------------------------------------

  /** Whether this may be changed. For a signed file that has to be said once. */
  may() {
    if (this.readonly) { toast('This is an earlier version. It can’t be changed.'); return false; } const { signed, guarded, lock } = this; if ((!signed && !guarded) || this.agreed) return true;
    if (!this.asking) {
      this.asking = true; const text = [];
      if (guarded && lock.needed) text.push(h('p', {}, 'If you change it, the new version is saved without the password. This program only reads the old kind of encryption that passwords in PDFs use, and doesn’t write it.'), h('p', {}, 'In Drive the file stays encrypted like everything else there. But a copy that you download or send can be opened by anybody who gets it.'));
      if (guarded && lock.limits.length) text.push(h('p', {}, `The author asked that this file isn’t ${wishes(lock.limits)}. ${lock.needed ? 'The new version doesn’t say that any more.' : 'If you change it, the new version doesn’t say that any more.'}`));
      if (signed) text.push(h('p', {}, guarded ? 'The file is digitally signed too. It has to be written anew, so the new version has no signature that holds.' : 'If you change it, the digital signature no longer holds for the file as it is then. Other programs will say that it was changed after it was signed.'));
      text.push(h('p', { class: 'alpdf-hint' }, guarded ? 'The version you have now stays as it is, under History.' : 'What was signed stays in the file as it was, and your change is written behind it.'));
      const box = dialog(guarded ? lock.needed ? 'This file has a password' : 'The author set limits' : 'This file is signed', h('div', {}, text), [button('Leave it as it is', () => box.close(), 'quiet', { autofocus: true }), button(guarded && lock.needed ? 'Change it without the password' : 'Change it anyway', () => { this.agreed = true; box.close(); }, 'solid')], { back: this.view.el }); box.addEventListener('close', () => { this.asking = false; });
    } return false;
  }
  do(label, f, o) { if (!this.may()) return null; try { return this.book.do(label, f, o) ?? true; } catch (e) { if (!(e instanceof Trouble)) console.error(e); toast(e instanceof Trouble ? e.message : 'This didn’t work, and nothing was changed.'); return null; } }
  pageRef(t, i) { if (!t.doc.pages[i].ref) Pdf.flatPages(t); return t.doc.pages[i].ref; }
  replace(label, bytes) { this.tools.pick(null); this.book.replace(label, bytes); }
  undo() { this.flush(); if (this.tools.kind === 'black' && this.tools.black.length) { const b = this.tools.black.pop(), x = this.view.sheets.find((q) => q.id === b.id); if (x) this.tools.drawBlack(x); this.bars.tool(); return; } this.tools.pick(null); const s = this.book.undo(); if (s) this.tellSoon(`Undone: ${s.label}`); }
  redo() { this.flush(); this.tools.pick(null); const s = this.book.redo(); if (s) this.tellSoon(`Done again: ${s.label}`); }
  /** What was undone is shown, and said to those who can't see it. */
  tellSoon(t) { this.quietly.textContent = t; const ids = this.touched, { view } = this; if (!ids?.size || !view.seen) return; const l = view.sheets.filter((x) => ids.has(x.id)); if (l.length && l.length < 3 && !l.some((x) => x.i >= view.seen[0] && x.i <= view.seen[1])) view.go(l[0].i); }
  heard(x) {
    const { view } = this;
    if (x.all) { this.reopen(); view.build(true); view.stale(null, true); } else {
      this.engine.update(x.list, x.trailer, x.ink); const n = new Set(x.nums), { doc } = this.book, ids = new Set(), before = view.sheets.map((s) => `${s.id} ${s.m}`).join();
      if (!x.ink) doc.pages.forEach((p) => { if (!p.ref) return; const raw = p.dict.raw('Annots'), l = p.dict.get('Annots'); if (n.has(p.ref.num) || (raw instanceof Pdf.Ref && n.has(raw.num)) || (Array.isArray(l) && l.some((r) => r instanceof Pdf.Ref && n.has(r.num)))) ids.add(p.ref.num); });
      const now = doc.pages.map((p, i) => `${p.ref ? p.ref.num : `d${i}`} ${Pdf.place(doc.frame(p), 1, 0).m}`).join(); if (now !== before) { view.build(); this.search.run++; if (!this.search.el.hidden) this.search.find(); }
      this.touched = ids; view.stale(x.ink ? null : ids, x.ink); if (now !== before || (this.side.open && this.side.tab !== 'pages')) this.side.fill();
    }
    if (x.all) this.side.fill(); this.bars.steps(); this.changedHere();
  }
  reopen() { this.engine.close(); const { doc } = this.book; this.engine = Pdf.engine(doc.whole ?? doc.b); if (doc.changed.size) this.engine.update([...doc.changed].map(([n, v]) => [n, v === null ? null : Pdf.toBytes(v)]), Pdf.bytes(Pdf.write(doc.trailer)), true); this.view.job = null; }
  dress(x) { this.tools.dressLinks(x); this.tools.dressMarks(x); this.fill.dress(x); this.tools.drawBlack(x); this.search.paint(x); }
  turnPage(i, by) { this.do('Turn a page', (t) => { Pdf.turnPages(t, [i], by); return true; }); }
  crop(all) { const { x, r } = this.tools.crop, list = all ? this.view.sheets.map((s) => s.i) : [x.i]; this.tools.choose('select'); this.do('Crop', (t) => { Pdf.cropPages(t, list, r); return true; }); }
  pickFiles(then, accept = '.pdf,application/pdf,image/*', several = true) { const i = h('input', { type: 'file', accept, multiple: several, hidden: true }); i.addEventListener('change', () => { const l = [...i.files]; i.remove(); if (l.length) then(l); }); i.addEventListener('cancel', () => i.remove()); this.el.append(i); i.click(); }
  /** Pages of other files, or pictures, before the page `at`. */
  async insert(files, at) {
    if (!this.may()) return; const parts = [];
    for (const f of files) { try { const b = new Uint8Array(await f.arrayBuffer()); if (Pdf.find(b, '%PDF', 0, 1100) >= 0) { const d = await this.openOther(f.name, b); if (!d) continue; if (!d.pages.length) throw new Trouble('It has no page that can be read.'); parts.push({ doc: d }); } else parts.push({ picture: await Pdf.readPicture(b) }); } catch (e) { toast(`${f.name} can’t be put in. ${e.message}`); } }
    if (!parts.length) return; const n = this.view.sheets.length, { box, turn } = this.book.doc.frame(this.book.doc.pages[Math.max(0, Math.min(n - 1, at - 1))]), wide = [box[2] - box[0], box[3] - box[1]].sort((a, b) => a - b); let came = 0;
    if (this.do('Put pages in', (t) => { const fresh = parts.flatMap((p) => (p.doc ? Pdf.bring(t, p.doc, p.doc.pages.map((_, i) => i)) : [Pdf.picturePage(t, p.picture, wide)])); came = fresh.length; Pdf.arrange(t, [...Array(at).keys(), ...fresh.map(() => null), ...Array.from({ length: n - at }, (_, i) => at + i)], fresh); return true; })) { this.view.go(at); toast(`${Pdf.manyOf(came, 'page')} came in`, 'Undo', () => this.undo()); }
  }
  /** Another file for its pages. If it has a password, that is asked for, and null comes back if somebody doesn't want to say it. */
  async openOther(name, b) {
    try { return Pdf.plain(b).doc; } catch (e) { if (e.kind !== 'locked') throw e; }
    return new Promise((ok) => {
      let doc = null; const field = passwordField((p) => { try { ({ doc } = Pdf.plain(b, p)); } catch (e) { if (e.kind === 'locked') return WRONG; toast(e.message); } field.input.value = ''; box.close(); return null; });
      const box = dialog(`${name} has a password`, h('div', {}, field.el, h('p', { class: 'alpdf-hint' }, 'Its pages come in without it. Anybody who can open this file can see them.')), [button('Cancel', () => box.close())], { back: this.view.el }); field.input.focus(); box.addEventListener('close', () => { field.input.value = ''; ok(doc); });
    });
  }
  pickPicture() { this.pickFiles(([f]) => this.placePicture(f), 'image/*', false); }
  async placePicture(f) {
    if (!this.may()) return; let p; try { p = await Pdf.readPicture(new Uint8Array(await f.arrayBuffer()), 2400); } catch (e) { toast(e.message); return; }
    const r = this.view.el.getBoundingClientRect(), at = this.view.place(r.left + this.view.el.clientWidth / 2, r.top + this.view.el.clientHeight / 2); if (!at) return; const x = at.sheet, k = Math.min(x.w * 0.5 / p.w, x.h * 0.4 / p.h, 0.75), w = p.w * k, t = p.h * k, px = Math.max(w / 2, Math.min(x.w - w / 2, at.px)), py = Math.max(t / 2, Math.min(x.h - t / 2, at.py));
    this.tools.choose('select'); this.tools.put(at.i, { kind: 'picture', picture: p, rect: Pdf.around(x.inv, [px - w / 2, py - t / 2, px + w / 2, py + t / 2]) }, (o) => this.tools.pick(o));
  }
  async work(title, what, args) { this.flush(); const go = Pdf.busyBox(title, async () => this.engine.work(what, this.book.bytes(), args), this.view.el); this.working = go.catch(() => {}); try { return await go; } finally { this.working = null; } }
  ask(title, content, yes) { return new Promise((ok) => { let v = false; const box = dialog(title, content, [button('Cancel', () => box.close()), button(yes, () => { v = true; box.close(); }, 'solid', { autofocus: true })], { back: this.view.el }); box.addEventListener('close', () => ok(v)); }); }

  // ---- getting around ------------------------------------------------------------------------------------------------------------------------

  jump(i, to = {}) { this.view.go(i, { x: to.x ?? null, y: to.y ?? null, smooth: Math.abs(i - this.view.at) < 3 }); }
  dark(on, quiet) { this.el.classList.toggle('dark', on); if (!quiet) this.keepPrefs({ dark: on }); }
  keepPrefs(c) { Object.assign(this.prefs, c); try { localStorage.setItem('pdf', JSON.stringify({ ...stored(), ...c })); } catch { /* then it is only for now */ } }
  /** Which file this is, without its name: only so that it opens again where somebody stopped. */
  keyOf() { const { doc } = this.book, id = doc.trailer.list('ID')?.[0]; return Pdf.fileMark(typeof id === 'string' && id.length > 7 ? Pdf.bytes(id) : doc.b.subarray(0, 4096)).toString().slice(0, 24); }
  remember() { if (!this.ready_) return; clearTimeout(this.soon); this.soon = setTimeout(() => this.rememberNow(), 400); }
  rememberNow() { clearTimeout(this.soon); const { view } = this, y = view?.el.scrollTop, x = view?.sheetAt(y); if (!x || !this.ready_ || !view.el.clientHeight) return; const seen = { ...stored().seen }; delete seen[this.mark]; const l = Object.entries(seen).slice(-59); this.keepPrefs({ seen: { ...Object.fromEntries(l), [this.mark]: [x.i, +((y - x.top) / (x.h * view.k)).toFixed(4)] } }); }
  copy() { this.copyText(this.view.copied()); }
  /** An author can ask that nothing is copied. A file can't enforce that, so it is said and not refused. */
  get copied() { return this.lock?.limits.includes('copy') ? 'Copied. The author asked that nothing is copied from this file.' : 'Copied'; }
  async copyText(t) { try { await navigator.clipboard.writeText(t); toast(this.copied); } catch { const had = document.activeElement, a = h('textarea', { class: 'alpdf-away' }); a.value = t; this.el.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); had?.focus?.({ preventScroll: true }); toast(ok ? this.copied : 'The browser doesn’t allow copying here.'); } }
  key(e, loose = false) {
    if (e.defaultPrevented || document.querySelector('.alpdf-popup, .alpdf-box[open]') || this.el.querySelector('.alpdf-browser')) return; const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), typing = e.target.closest?.('input, textarea, select, .alpdf-field'); let ate = true;
    if (ctrl && k === 'f') this.search.show(); else if (ctrl && k === 'p') this.print(); else if (ctrl && (k === '+' || k === '=')) this.view.zoomStep(1); else if (ctrl && k === '-') this.view.zoomStep(-1); else if (ctrl && k === '0') this.view.zoomTo(1);
    else if (ctrl && k === 'z' && !(typing && typing.dataset?.dirty)) { if (e.shiftKey) this.redo(); else this.undo(); } else if (ctrl && k === 'y') this.redo(); else if (typing) { if (e.key === 'Escape') { e.target.blur(); this.view.el.focus({ preventScroll: true }); } else ate = false; } else if (ctrl && k === 'a') this.view.selectAll(); else if (loose || e.target.closest('.alpdf-view') || e.target === this.el) {
      if (this.tools.key(e)) { /* it was for a mark or a tool */ } else if (!ctrl && !e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && this.view.stack.offsetWidth <= this.view.el.clientWidth) this.view.go(this.view.at + (e.key === 'ArrowRight' ? 1 : -1)); else ate = false;
    } else ate = false;
    if (ate) { e.preventDefault(); e.stopPropagation(); }
  }

  // ---- saving, and other computers --------------------------------------------------------------------------------------------------------------

  flush() { this.tools?.write?.keep(); this.tools?.flushCard?.(); this.fill?.flush(); }
  changedHere() { if (this.readonly) return; this.dirty = true; this.timer ||= setTimeout(() => this.save(), Math.max(800, this.file.pause || 0)); }
  /** One after the other. What is saved is only made when it is its turn. */
  save() {
    if (!this.book) return Promise.resolve(); this.flush(); clearTimeout(this.timer); this.timer = null;
    if (this.saving) return this.dirty ? (this.next ??= this.saving.then(() => { this.next = null; return this.save(); })) : this.saving;
    if (!this.dirty || this.readonly) return Promise.resolve();
    this.dirty = false; const plain = this.book.bytes(), bytes = this.asSaved(plain);
    this.saving = (async () => { try { await this.file.save(bytes); this.last = bytes; this.base = plain; this.failed = false; if (this.lock?.needed && !this.gone) this.bare(bytes !== this.lock.whole); } catch (e) { if (!this.failed) toast(`It couldn’t be saved. ${e?.message || ''}`); this.failed = this.dirty = true; if (!this.gone) this.timer ||= setTimeout(() => this.save(), 4000); } finally { this.saving = null; } })();
    return this.saving;
  }
  /** Another computer saved this file. If both changed the same thing this fails, and Drive keeps both versions. */
  async changed(bytes) {
    await this.working; if (this.gone) return; if (!this.book) { this.last = bytes; await this.start(); return; }
    this.flush(); const mine = this.dirty || this.saving ? this.book.bytes() : this.base, own = !same(mine, this.base); if (same(bytes, this.asSaved(mine))) { this.last = bytes; this.base = mine; return; }
    let now; try { now = Pdf.plain(bytes, this.password); } catch (e) { if (e.kind === 'locked') toast('What another computer saved has another password. Drive keeps both versions.'); throw e; }
    // A password that somebody has just given the file isn't dropped without asking.
    const theirs = now.doc.whole, lock = now.lock && { ...now.lock, whole: bytes, plain: theirs }; if (own && lock?.needed && !(this.lock?.needed && this.agreed)) { toast('Another computer gave this file a password. Drive keeps both versions.'); throw new Trouble('One version has a password, so both are kept.', 'clash'); }
    let out = theirs; if (own) try { out = Pdf.merge(this.base, mine, theirs); } catch (e) { toast('Another computer changed the same thing. Drive keeps both versions.'); throw e; }
    const book = new Pdf.Book(out); if (!book.doc.pages.length) throw new Trouble('What another computer saved can’t be read.');
    const { tools, view } = this, on = tools.on?.num, w = tools.write; if (w) w.done(); book.heard = (x) => this.heard(x); const had = this.lock; this.book = book; this.last = bytes; this.base = theirs; this.lock = lock; if (lock && !own) this.agreed = false; if (had?.needed) this.bare(!lock?.needed); this.reopen(); view.build(); view.stale(null, true); tools.held.clear(); tools.black = tools.black.filter((b) => view.sheets.some((x) => x.id === b.id)); tools.on = null; if (on) { const o = tools.find(on); if (o) tools.pick(o, true); }
    this.side.fill(); if (!this.search.el.hidden) this.search.find(); this.bars.tool(); if (!same(out, theirs)) this.changedHere(); else { this.dirty = false; }
  }
  async close() {
    while (this.book && !this.readonly && (this.saving || this.dirty)) { await this.save(); if (this.failed) throw new Error('It couldn’t be saved, so it is still open. It is tried again in a moment.'); }
    this.flush(); if (this.dirty && this.book) return this.close(); if (this.view) this.rememberNow();
    this.gone = true; this.password = ''; this.el.querySelectorAll('.alpdf-password input').forEach((i) => { i.value = ''; }); clearTimeout(this.timer); clearTimeout(this.soon); closePopup(true); document.removeEventListener('keydown', this.onkey); document.removeEventListener('copy', this.oncopy); document.removeEventListener('paste', this.onpaste); this.side?.close(); this.view?.close(); this.engine?.close(); this.el.remove();
  }
}
Object.assign(App.prototype, Pdf.jobs);

Object.assign(Pdf, {
  App, wishes,
  open(element, file, options = {}) {
    const app = new App(element, file, options), ready = app.start();
    ready.catch((e) => { console.error(e); app.cant(new Trouble('Something went wrong while this file was opened.')); });
    return {
      app, ready, back: () => app.handBack(),
      async changed(bytes) { await ready; await app.changed(bytes); },
      async save() { await ready; await app.save(); },
      async close() { await ready.catch(() => {}); await app.close(); },
      /** The file as it is on the screen, for a draft. */
      bytes() { if (!app.book || app.readonly || app.gone) return null; app.flush(); return app.bytes(); },
      get unsaved() { return !app.gone && !app.readonly && !!(app.dirty || app.saving || app.fill?.wait.size || (app.tools?.write && app.tools.write.area.value !== '' && app.tools.write.area.value.trimEnd() !== (app.tools.write.ref ? Pdf.words(app.book.doc.get(app.tools.write.ref)?.get('Contents')) : ''))); },
    };
  },
});
})();
