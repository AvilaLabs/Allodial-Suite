// A form that is open: saving, undoing, what comes from other computers, and the ways answers come in.
'use strict';

(() => {
const { ui, read, write, join, meet, sameBytes, newId, pack, plural, NAMES, EMPTY } = Forms, E = Forms.edit;
const { menu, dialog, toast, button, tool, area, toggle, chips, give, K, still, touch } = ui;
const here = () => (touch() ? 'device' : 'computer');

let styled = false;
/** The style of the form itself is a part of the page that is sent, so it is in fill.js. */
function style() { if (styled) return; styled = true; document.head.append(h('style', {}, Forms.STYLE)); }

class App {
  constructor(el, file, options) {
    style();
    this.host = el; this.file = file; this.options = options || {}; this.readonly = !!file.readonly; this.tab = 'ask'; this.undos = []; this.redos = []; this.had = []; this.count = 0;
    this.me = new Date().toISOString().slice(0, 10).replaceAll('-', '') + newId(6);
    this.live = h('p', { class: 'alf-live', role: 'status' }); this.stage = h('div', { class: 'alf-stage', tabindex: '-1' }); this.bar = h('div', { class: 'alf-tools' });
    this.el = h('div', { class: 'alf' }, this.bar, this.stage, this.live);
    this.el.addEventListener('keydown', (e) => this.key(e));
    // Files that are dropped here are for the form. Drive doesn't get to see them.
    for (const t of ['dragenter', 'dragover', 'dragleave', 'drop']) this.el.addEventListener(t, (e) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); this.dropping(t, e); });
    el.replaceChildren(this.el);
  }
  async start() {
    this.live.textContent = 'Opening';
    let bytes;
    try { bytes = await this.file.read(); this.doc = read(bytes); } catch (e) { this.el.replaceChildren(h('div', { class: 'alf-broken' }, h('h2', {}, 'This can’t be opened'), h('p', {}, String(e.message || e)))); this.dead = true; return; }
    this.live.textContent = ''; this.last = bytes;
    if (this.doc.id === EMPTY && !this.readonly) this.doc = { ...this.doc, id: newId() };
    this.had.push(this.doc);
    this.builder = new Forms.Builder(this); this.results = new Forms.Results(this);
    this.draw();
    if (!this.readonly && !Object.keys(this.doc.items).length && !this.doc.form.title && !touch()) this.builder.focus('form:title');
  }

  // ---- what you see ----------------------------------------------------------------------------------------------------------------------

  draw(slide) {
    const had = this.el.contains(document.activeElement), n = Object.keys(this.doc.answers).length, tab = this.tab, at = tab === 'ask' ? this.builder : this.results;
    const key = pack([tab, n, this.undos.length > 0, this.redos.length > 0, Object.keys(this.doc.kept).length > 0]);
    if (key !== this.drawn) { // the buttons stay as they are for as long as they say the same
      const k = this.bar.contains(document.activeElement) ? document.activeElement.dataset.k : null; this.drawn = key;
      this.bar.replaceChildren(...[!this.readonly && h('div', { class: 'alf-group' }, tool('undo', K('Undo (Ctrl+Z)'), () => this.undo(), { disabled: !this.undos.length, 'data-k': 'undo' }), tool('redo', K('Redo (Ctrl+Y)'), () => this.redo(), { disabled: !this.redos.length, 'data-k': 'redo' })),
        chips('What is shown', [['ask', 'Questions'], ['got', n ? `Answers (${n})` : 'Answers']], tab, (t, keys) => this.go(t, keys)),
        h('div', { class: 'alf-group alf-right' }, tool('eye', 'See it as others will', () => this.preview(), { 'data-k': 'see' }), !this.readonly && tool('sliders', 'Settings', () => this.settings(), { 'data-k': 'settings' }), !this.readonly && button('Collect answers', (e) => this.collect(e.currentTarget), 'solid', { 'aria-haspopup': 'menu', 'data-k': 'collect' }))].filter(Boolean));
      if (k) this.bar.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
    }
    if (this.stage.firstChild !== at.el) this.stage.replaceChildren(at.el);
    at.draw(slide);
    // Without this the keys would go nowhere when what had the cursor is gone.
    if (had && !this.el.contains(document.activeElement)) this.stage.focus({ preventScroll: true });
  }
  go(tab, keys) {
    if (tab === this.tab) return;
    const tops = this.tops ??= {}; tops[this.tab] = this.stage.scrollTop; this.tab = tab; this.draw(false); this.stage.scrollTop = tops[tab] || 0;
    if (keys) this.bar.querySelector(`[data-k="chip:${tab}"]`)?.focus();
    if (!still()) this.stage.firstChild.animate([{ opacity: 0, transform: `translateX(${tab === 'got' ? 16 : -16}px)` }, { opacity: 1, transform: 'none' }], { duration: 160, easing: ui.EASE });
  }
  /** Closes what is open in here, one thing at a time, and says if there was anything. For Android's Back. */
  goBack() {
    if (this.dead || this.gone) return false;
    if (ui.isOpen()) { ui.closePopup(true); return true; }
    if (this.tab === 'got') { if (!this.results.goBack()) this.go('ask'); return true; }
    if (this.builder.active) { this.builder.open(null); return true; }
    return false;
  }
  say(text) { this.live.textContent = ''; setTimeout(() => { this.live.textContent = text; }, 30); }
  key(e) {
    if (this.readonly || e.defaultPrevented) return;
    const c = ui.MAC ? e.metaKey : e.ctrlKey, k = e.key.toLowerCase();
    if (!c || e.altKey) return;
    if (k === 'z') { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) this.redo(); else this.undo(); } else if (k === 'y') { e.preventDefault(); e.stopPropagation(); this.redo(); }
  }

  // ---- changing and undoing -----------------------------------------------------------------------------------------------------------------

  /** Takes over a changed form. `how` groups the letters that are typed into one box, so that they are undone together. */
  apply(doc, { how = null, undo = true, quiet = false } = {}) {
    if (this.readonly || doc === this.doc) return false;
    const no = Forms.tooMany(this.doc, doc); if (no) { if (quiet) throw new Error(no); toast(no); return false; }
    const t = performance.now(), last = this.undos.at(-1);
    if (undo) {
      if (how && last?.how === how && last.after === this.doc && t - last.t < 1500 && t - last.began < 8000) Object.assign(last, { after: doc, t }); else this.undos.push({ before: this.doc, after: doc, how, t, began: t, tab: this.tab });
      if (this.undos.length > 500) this.undos.shift();
      this.redos = [];
    }
    this.doc = doc; this.changedHere(); this.draw(); return true;
  }
  /** Takes back the last step and leaves everything that came from somewhere else since. */
  turn(from, to) {
    const s = from.pop(); if (!s) return;
    const now = this.doc, doc = now === s.after ? (s.before.seen === now.seen ? s.before : { ...s.before, seen: now.seen }) : join(s.after, now, s.before, { undo: true });
    to.push({ before: now, after: doc, tab: s.tab });
    // What was filled in on this computer in the meantime isn't a part of any step.
    this.doc = doc; this.changedHere();
    const moved = this.where(now, doc);
    if (moved === 'answers') this.go('got'); else if (moved && this.tab !== 'ask') this.go('ask');
    this.draw();
    if (moved && moved !== 'answers' && moved !== 'form' && this.builder.cards.has(moved)) { if (!this.el.contains(document.activeElement) || !document.activeElement.dataset.k?.startsWith(moved)) this.builder.see(this.builder.cards.get(moved).el); } else if (moved === 'form') this.stage.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });
  }
  undo() { this.turn(this.undos, this.redos); }
  redo() { this.turn(this.redos, this.undos); }
  /** Which question is different between two forms, so that it can be shown. */
  where(a, b) {
    if (a.form !== b.form && !Forms.same(a.form, b.form)) return 'form';
    for (const k of new Set([...Object.keys(b.items), ...Object.keys(a.items)])) if (a.items[k] !== b.items[k] && !Forms.same(a.items[k], b.items[k])) return b.items[k] ? k : 'gone';
    return a.answers === b.answers ? null : 'answers';
  }
  /** A new form is called what its title says. */
  nameFile() { const t = this.doc.form.title?.trim(); if (t && !this.readonly && /^Untitled( \(?\d+\)?)?$/.test(this.file.name)) Promise.resolve(this.file.rename(t.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 100))).catch(() => {}); }

  // ---- saving, and what other computers write -------------------------------------------------------------------------------------------------

  changedHere() { this.typed = this.dirty = true; const pause = Math.max(800, this.file.pause || 0); this.timer ||= setTimeout(() => this.save(), pause); }
  /** What was changed since the last time gets a number, so that everybody can tell whether they have it. */
  number() {
    if (!this.typed) return;
    this.typed = false;
    const seen = { ...this.doc.seen, [this.me]: ++this.count }, names = Object.keys(seen).sort();
    for (const n of names.slice(0, Math.max(0, names.length - NAMES))) if (n !== this.me) delete seen[n]; // the oldest go first, as a name starts with its day
    this.renumber({ ...this.doc, seen }); this.keep(this.doc);
  }
  /** The same form with other numbers in it. A step that can be undone still ends in it. */
  renumber(doc) { const last = this.undos.at(-1); if (last?.after === this.doc) last.after = doc; this.doc = doc; }
  keep(doc) { this.had.push(doc); if (this.had.length > 200) this.had = this.had.filter((_, i) => i === 0 || i > 100 || i % 4 === 0); }
  /** One after the other. What is saved is only made when it is its turn. */
  save() {
    clearTimeout(this.timer); this.timer = 0;
    if (!this.dirty || this.readonly || this.dead) return this.saving;
    if (this.saving) return this.next ??= this.saving.then(() => { this.next = null; return this.save(); });
    this.dirty = false; this.number();
    const bytes = write(this.doc);
    return this.saving = (async () => {
      try { await this.file.save(bytes); this.last = bytes; this.failed = false; } catch (e) {
        if (!this.failed) toast(`It couldn’t be saved. ${e?.message || ''}`);
        this.failed = this.dirty = true; if (!this.gone) this.timer ||= setTimeout(() => this.save(), 4000);
      }
      this.saving = null;
    })();
  }
  /** Another computer saved the form. It is put together with what is here, and the cursor stays where it is. */
  changed(bytes) {
    if (this.dead || this.gone) return;
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (this.last && sameBytes(this.last, bytes)) return;
    let other;
    try { other = this.alike(read(bytes)); } catch (e) { toast(`What another computer saved can’t be read. ${e.message}`); return; }
    this.number();
    const mine = this.doc, met = this.readonly ? other : meet(this.had, mine, other), doc = met === mine ? mine : this.alike(met);
    this.keep(other);
    if (doc === mine) { if (!sameBytes(write(mine), bytes) && !this.readonly) { this.dirty = true; this.timer ||= setTimeout(() => this.save(), 800); } return; }
    // The question at the top of the window stays there, whatever is put in above it.
    const box = this.stage.getBoundingClientRect(), hold = this.tab === 'ask' && [...this.builder.cards.values()].find((c) => c.el.getBoundingClientRect().bottom > box.top + 10), y = hold && hold.el.getBoundingClientRect().top;
    this.doc = doc; this.draw(false);
    const now = hold && this.builder.cards.get(hold.id); if (now && this.stage.scrollTop) this.stage.scrollTop += now.el.getBoundingClientRect().top - y;
    if (!Forms.same(doc, other)) { this.keep(doc); if (!this.readonly) { this.dirty = true; this.timer ||= setTimeout(() => this.save(), 800); } } else this.last = bytes;
    if (this.kiosk && this.doc.form.closed) this.kiosk.stop();
  }
  /** What is the same as here becomes the one that is here, so that it doesn't have to be drawn again. */
  alike(other) {
    const mine = this.doc, one = (p, q) => { const out = {}; for (const k in q) out[k] = p[k] && Forms.lineOf(p[k]) === Forms.lineOf(q[k]) ? p[k] : q[k]; return out; };
    return { ...other, form: Forms.same(mine.form, other.form) ? mine.form : other.form, items: one(mine.items, other.items), answers: one(mine.answers, other.answers) };
  }
  async close() {
    if (this.gone) return;
    while (!this.dead && (this.saving || (this.dirty && !this.readonly))) { await this.save(); if (this.failed) throw new Error('It couldn’t be saved, so it is still open. It is tried again in a moment.'); }
    this.gone = true; clearTimeout(this.timer); ui.closePopup(true); this.kiosk?.stop(true); this.el.remove();
  }

  // ---- settings ------------------------------------------------------------------------------------------------------------------------------------

  settings() {
    const { form } = this.doc, set = (k) => (v) => this.apply(E.setForm(this.doc, { [k]: v }), { how: typeof v === 'string' ? `form ${k}` : null }), text = (k, label, hint, about) => { const t = area(form[k], set(k), { cls: 'alf-line', placeholder: hint, 'aria-label': label, maxlength: '20000' }); return h('div', { class: 'alf-set' }, h('h4', {}, label), about && h('p', { class: 'alf-hint' }, about), t); };
    const show = toggle('Show the points at the end', form.show, set('show')), hint = h('p', { class: 'alf-hint' }, 'The right answers are then also inside of a page that you send. Whoever knows where to look can find them there before answering.'), quiz = h('div', { class: 'alf-set', hidden: !form.quiz }, show, hint);
    const box = dialog('Settings', h('div', {}, text('thanks', 'What it says at the end', 'Below “Thank you”'), text('back', 'How the file with the answers gets back to you', 'Send it to ana@example.org', 'This stands at the end of a page that you send. If you leave it empty, it says to send the file to whoever gave them the form.'), text('shut', 'What it says when it takes no answers', 'This form doesn’t take answers any more.'),
      h('div', { class: 'alf-set' }, h('h4', {}, 'Points'), toggle('Give points for right answers', form.quiz, (v) => { set('quiz')(v); quiz.hidden = !v; }), h('p', { class: 'alf-hint' }, 'Each question then has a place for its points and for what is right.')), quiz,
      Object.keys(this.doc.kept).length > 0 && h('div', { class: 'alf-set' }, h('h4', {}, 'Left over from two computers'), h('p', { class: 'alf-hint' }, 'The same text was changed on two of them. One shows, and this is the other one.'), this.leftOver())), [button('Done', () => box.close(), 'solid')], { kind: 'alf-settings', back: this.bar.querySelector('[data-k=settings]') });
    for (const t of box.querySelectorAll('.alf-area')) t.tall();
  }
  leftOver() {
    const names = { title: 'Title', about: 'Description', text: 'Option', low: 'Lowest', high: 'Highest', thanks: 'At the end', back: 'How it gets back', shut: 'When it is closed', why: 'Why it is right', alt: 'Picture' }, box = h('ul', { class: 'alf-kept' });
    for (const [k, x] of Object.entries(this.doc.kept)) {
      const away = () => { const kept = { ...this.doc.kept }; delete kept[k]; li.remove(); return { ...this.doc, kept }; }, can = x.what !== 'text' && (x.of === 'form' || this.doc.items[x.of]);
      const li = h('li', {}, h('span', {}, h('small', {}, `${names[x.what] || 'Text'}${x.of !== 'form' && this.doc.items[x.of] ? ` of ${Forms.titleOf(this.doc.items[x.of])}` : ''}`), x.text), can && button('Use it', () => { const d = away(); this.apply(x.of === 'form' ? E.setForm(d, { [x.what]: x.text }) : E.setItem(d, x.of, { [x.what]: x.text })); }), button('Forget it', () => this.apply(away())));
      box.append(li);
    }
    return box;
  }

  // ---- preview, and filling it in here -------------------------------------------------------------------------------------------------------------

  /** The questions in a window over everything else. */
  over(label, cls, ...kids) {
    const box = h('dialog', { class: `alf-over-all ${cls}`, 'aria-label': label }, kids), back = document.activeElement;
    box.addEventListener('keydown', (e) => e.stopPropagation()); box.addEventListener('close', () => { if (box.stays) return; box.remove(); if (back?.isConnected) back.focus({ preventScroll: true }); });
    document.body.append(box); box.showModal();
    return box;
  }
  /** Just what somebody gets, so the page for it is made in the same way. */
  asSent(closed) { const o = Forms.toSend(this.doc); if (closed) o.form.closed = 1; return Forms.fromJson(JSON.parse(pack(o))); }
  preview() {
    ui.closePopup(true);
    const body = h('div', { class: 'alf-look' }), doc = this.asSent(), done = async () => h('p', { class: 'alf-hint' }, 'This was the preview, so nothing was kept.');
    let wide = this.look || 'wide';
    const bar = h('div', { class: 'alf-lookbar' }), top = () => bar.replaceChildren(h('strong', {}, 'Preview'), h('span', { class: 'alf-hint' }, 'Nothing you write here is kept'), chips('Width', [['wide', 'Wide'], ['phone', 'Phone']], wide, (w, keys) => { wide = this.look = w; body.dataset.look = w; top(); if (keys) bar.querySelector('[aria-checked=true]').focus(); }), tool('close', 'Close the preview', () => box.close())), box = this.over('Preview', 'alf-preview', bar, body);
    top(); body.dataset.look = wide;
    const f = Forms.fillIn(body.appendChild(h('div', { class: 'alf-frame' })), doc, { title: this.file.name, last: 'Done', finish: done, over: 'Once more' }); f.focus();
  }
  fillHere() {
    if (this.doc.form.closed) { const box = dialog('It doesn’t take answers', h('p', {}, 'You have stopped taking answers for this form.'), [button('Leave it so', () => box.close()), button('Take answers again', () => { box.close(); this.apply(E.setForm(this.doc, { closed: null })); this.fillHere(); }, 'solid')]); return; }
    if (!Forms.listed(this.doc.items).some(([, o]) => Forms.asks(o))) { toast('There is no question in it yet'); return; }
    const box = dialog(`Fill it in on this ${here()}`, h('div', {}, h('p', {}, 'The form takes the whole screen. After each person it starts again, and nobody sees by accident what the others have answered.'), h('p', { class: 'alf-hint' }, 'It isn’t a lock. Whoever wants to can leave it and look at everything that is open here. So stay near, or lock the rest of the computer in another way.'.replace('computer', here()))), [button('Cancel', () => box.close()), button('Begin', async () => { box.close(); try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch { /* it works in a window as well */ } this.kiosk = this.stand(); }, 'solid', { autofocus: true })]);
  }
  /** One person after another. What the last one wrote is gone from the screen before the next one comes. */
  stand() {
    const doc = this.asSent(), body = h('div', { class: 'alf-look' }), state = h('p', { class: 'alf-kiosk-says', role: 'status' });
    let ended = false, idle = 0, asks = null;
    const leave = h('button', { type: 'button', class: 'quiet alf-leave', onclick: () => { const q = dialog('Stop filling it in?', h('p', {}, 'Only whoever this form belongs to should leave here.'), [button('Go on', () => q.close(), 'solid', { autofocus: true }), button('Stop', () => { q.close(); me.stop(); })]); } }, 'Leave');
    const box = this.over('Fill in the form', 'alf-kiosk', body, leave, state); box.stays = true;
    // A browser closes such a window by itself if Escape is pressed often enough. Then it opens again.
    box.addEventListener('cancel', (e) => e.preventDefault()); box.addEventListener('close', () => { if (!ended) box.showModal(); });
    const page = Forms.fillIn(body.appendChild(h('div', { class: 'alf-frame' })), doc, { title: this.file.name, last: 'Done', over: 'Next person', finish: async (v) => {
      if (this.doc.form.closed) throw new Error(this.doc.form.shut || 'This form doesn’t take answers any more.');
      this.apply(E.addAnswer(this.doc, v, Date.now()), { undo: false, quiet: true });
      await this.save();
      state.textContent = this.failed ? 'This computer couldn’t store the last answer yet. It goes on trying, so please leave this window open.' : '';
      if (this.failed) { const wait = setInterval(() => { if (this.gone || (!this.dirty && !this.saving && !this.failed)) { clearInterval(wait); state.textContent = ''; } }, 1000); }
      return null;
    } });
    page.focus();
    const calm = () => { clearTimeout(idle); if (!ended) idle = setTimeout(ask, this.options.idle || 180e3); };
    /** Somebody has gone away in the middle of it. The next one shouldn't find what they wrote. */
    const ask = () => { if (page.done) { page.reset(); calm(); return; } if (!page.begun || asks) { calm(); return; } let left = this.options.idle ? 2 : 30; const say = h('p', {}, ''), tick = () => { say.textContent = `Otherwise what is written here is cleared in ${plural(left, 'second')}.`; if (left-- <= 0) { page.reset(); asks.close(); } }; asks = dialog('Are you still there?', say, [button('Yes, go on', () => asks.close(), 'solid', { autofocus: true })]); const t = setInterval(tick, 1000); tick(); asks.addEventListener('close', () => { clearInterval(t); asks = null; calm(); }); };
    for (const t of ['pointermove', 'pointerdown', 'keydown', 'input', 'scroll', 'wheel']) box.addEventListener(t, calm, { capture: true, passive: true });
    calm();
    const me = { page, stop: () => { if (ended) return; ended = true; box.stays = false; clearTimeout(idle); asks?.close(); box.close(); this.kiosk = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); if (!this.gone) { this.go('ask'); this.draw(); } } };
    return me;
  }

  // ---- answers from elsewhere --------------------------------------------------------------------------------------------------------------------------

  collect(near) {
    menu(near, [[`Fill it in on this ${here()}`, () => this.fillHere(), { icon: 'screen', about: 'One person after another' }], ['Save it as a page to send', () => this.givePage(), { icon: 'page', about: 'It opens in a browser on a computer, also without a connection' }], null, ['Take in files that came back', () => this.askAnswers(), { icon: 'take', about: touch() ? 'From people you have sent the page to' : 'Or drop them onto the form' }], ['Paste answers as text', () => this.pasteAnswers(), { icon: 'text' }]], { right: true, kind: 'alf-roomy' });
  }
  givePage() {
    if (!Forms.listed(this.doc.items).some(([, o]) => Forms.asks(o))) { toast('There is no question in it yet'); return; }
    const box = dialog('A page to send', h('div', {}, h('p', {}, 'You get one file. Send it to whoever should fill it in. They open it in a browser on a computer, and it doesn’t need a connection.'), h('p', {}, 'On a phone it may not work. iPhones usually show only a preview of such a file.'), h('p', {}, 'At the end it gives them a small file with their answers, which they send back to you. '.concat(touch() ? 'Take those files in here, with “Take in files that came back”.' : 'Drop those files onto this form.')), h('p', { class: 'alf-hint' }, 'The files with answers aren’t encrypted. Whoever carries or stores them on the way can read them, so think about how they are sent. The page itself has your questions in it, and none of the answers you have so far.')), [button('Cancel', () => box.close()), button('Save the page', async () => { box.close(); try { const name = this.doc.form.title || this.file.name; give(new Blob([await Forms.pageToSend(this.doc, this.file.name)], { type: 'text/html;charset=utf-8' }), `${name.slice(0, 80)}.html`); toast('The page is with your downloads'); } catch (e) { toast(e.message); } }, 'solid', { autofocus: true })]);
  }
  async giveTable(end) {
    const name = this.doc.form.title || this.file.name;
    try { const blob = await Forms.exports[end](write(this.doc), name); give(blob, `${name.slice(0, 80)}, answers.${end}`); } catch (e) { toast(`This couldn’t be saved. ${e.message}`); }
  }
  askAnswers() { const i = h('input', { type: 'file', multiple: true }); i.addEventListener('change', () => this.takeFiles([...i.files])); i.click(); }
  pasteAnswers() {
    const t = h('textarea', { class: 'alf-line', rows: '7', placeholder: 'Paste it here', 'aria-label': 'Answers as text', autofocus: true }), box = dialog('Paste answers as text', h('div', {}, h('p', {}, 'Whoever filled in the page can copy their answers as text instead of sending a file.'), t), [button('Cancel', () => box.close()), button('Take them in', () => { box.close(); this.takeTexts([['The text', t.value]]); }, 'solid')], { kind: 'alf-settings' });
  }
  dropping(type, e) {
    if (type === 'dragenter') this.hover = (this.hover || 0) + 1; else if (type === 'dragleave') this.hover = Math.max(0, (this.hover || 0) - 1); else if (type === 'drop') this.hover = 0;
    this.el.classList.toggle('alf-over-file', !this.readonly && this.hover > 0);
    if (type !== 'drop' || this.readonly || this.dead) return;
    const files = [...e.dataTransfer.files], pics = files.filter((f) => f.type.startsWith('image/')), card = e.target.closest?.('.alf-card')?.dataset.id || (e.target.closest?.('.alf-top') && 'form');
    if (this.tab === 'ask' && card && pics.length === 1 && files.length === 1) { this.builder.putPicture(card, pics[0]); return; }
    this.takeFiles(files);
  }
  /** Reads files that somebody sent. Each of them can be anything. */
  async takeFiles(files) {
    if (!files.length || this.readonly) return;
    const texts = [], bad = [];
    for (const f of files.slice(0, 5000)) { if (f.size > 4e6) { bad.push([f.name, 'It is too large to be a file with answers.']); continue; } try { texts.push([f.name, await f.text()]); } catch { bad.push([f.name, 'It can’t be read.']); } }
    if (files.length > 5000) bad.push(['The rest', 'Not more than 5000 files at a time.']);
    this.takeTexts(texts, bad);
  }
  takeTexts(texts, bad = [], sure = false) {
    const found = []; bad = [...bad];
    for (const [name, text] of texts) try { found.push([name, Forms.readAnswerFile(text)]); } catch (e) { bad.push([name, e.message]); }
    if (this.doc.form.closed && !sure && found.length) { const box = dialog('Take these in anyway?', h('p', {}, `You have stopped taking answers for this form, and ${plural(found.length, 'file')} with answers came in.`), [button('Leave them out', () => box.close()), button('Take them in', () => { box.close(); this.takeTexts(texts, bad, true); }, 'solid')]); return; }
    let doc = this.doc; const n = { new: 0, changed: 0, again: 0 }, other = [], deleted = [], notes = [];
    for (const [name, a] of found) {
      const r = E.takeAnswer(doc, a); doc = r.doc;
      if (r.what === 'other') other.push([name, a]); else if (r.what === 'deleted') deleted.push([name, a]); else { n[r.what]++; if (r.notes?.length) notes.push([name, r.notes]); }
    }
    const came = n.new + n.changed; if (came && !this.apply(doc)) return;
    const said = [n.new && `${plural(n.new, 'answer')} came in`, n.changed && `${plural(n.changed, 'answer')} replaced an older one from the same person`, n.again && `${n.again === 1 ? 'one was' : `${n.again} were`} here already`].filter(Boolean).join(', '), line = said && `${said[0].toUpperCase()}${said.slice(1)}`;
    if (came) this.go('got');
    if (!bad.length && !other.length && !deleted.length && !notes.length) { toast(line || 'There was nothing in it', came ? 'Undo' : null, () => this.undo()); return; }
    const some = (l, say) => h('ul', { class: 'alf-found' }, l.slice(0, 50).map(say), l.length > 50 && h('li', {}, `and ${l.length - 50} more`)), WHY = { gone: 'This question isn’t in the form any more.', out: 'This question was taken out of the form. The answer is with it, at the end of the results.', kind: 'The question asks for something else now.', option: 'This can’t be chosen any more.', name: '' };
    const box = dialog(came ? 'What came in' : 'Nothing new came in', h('div', {}, line && h('p', {}, `${line}.`),
      notes.length > 0 && [h('h4', {}, 'What doesn’t fit the form as it is now'), h('p', { class: 'alf-hint' }, 'The form was changed after they got it. What doesn’t fit is kept with the answer, and you find it under One by one.'), some(notes, ([name, l]) => h('li', {}, h('strong', {}, name), l.slice(0, 20).map((x) => h('span', { class: 'alf-odd' }, h('small', {}, x.title), x.text, WHY[x.why] && h('small', {}, WHY[x.why])))))],
      deleted.length > 0 && [h('h4', {}, 'Deleted here before'), some(deleted, ([name]) => h('li', {}, name)), button(deleted.length === 1 ? 'Take it in after all' : 'Take them in after all', () => { box.close(); let d = this.doc; for (const [, a] of deleted) d = E.takeAnswer(d, a, { force: true }).doc; if (!this.apply(d)) return; this.go('got'); toast(`${plural(deleted.length, 'answer')} came in`, 'Undo', () => this.undo()); }, 'quiet edge')],
      other.length > 0 && [h('h4', {}, 'For another form'), some(other, ([name, a]) => h('li', {}, name, h('small', {}, a.title ? `It belongs to “${a.title.slice(0, 200)}”.` : 'It doesn’t say which.')))],
      bad.length > 0 && [h('h4', {}, 'Not read'), some(bad, ([name, why]) => h('li', {}, name, h('small', {}, why)))]), [button('Close', () => box.close(), 'solid', { autofocus: true })], { kind: 'alf-settings' });
  }
}

/** Shows a form in `element`. `file` is what docs/PROGRAMS.md describes. */
Forms.open = function open(element, file, options) {
  const app = new App(element, file, options), ready = app.start();
  return {
    ready, app, // for the tests
    async changed(bytes) { await ready; app.changed(bytes); },
    async save() { await ready; await app.save(); },
    async close() { await ready; await app.close(); },
    back: () => app.goBack(),
    get unsaved() { return !app.dead && !app.gone && !app.readonly && !!(app.dirty || app.saving); },
    /** The file as it is on the screen, for the draft. It isn't saved with that. */
    bytes: () => { if (app.dead || app.gone || app.readonly || !app.doc) return null; app.number(); return write(app.doc); },
  };
};
})();
