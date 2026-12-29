// The answers: what they come to, one at a time, and as a table.
'use strict';

(() => {
const { ui, sums, titleOf, inWords } = Forms, E = Forms.edit;
const { mark, menu, dialog, toast, button, tool, toggle, chips, still, touch } = ui;
const { plural } = Forms;

const share = (n, of) => (of ? `${Math.round(n / of * 100)}%` : '');
const when = (t) => { if (!t) return 'No time'; const d = new Date(t); return `${d.getDate()} ${Forms.MONTHS[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

class Results {
  constructor(app) {
    this.app = app; this.view = 'sum'; this.at = null; this.more = new Set(); this.rows = 100;
    this.el = h('div', { class: 'alf-results' });
    this.el.addEventListener('keydown', (e) => { if (this.view !== 'one' || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.closest('[role=radiogroup]')) return; const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by) { e.preventDefault(); this.step(by); } });
  }
  get doc() { return this.app.doc; }
  /** From one answer back to where it was opened, and from there to all of them together. */
  goBack() {
    const f = this.from; if (this.view === 'sum' || !Object.keys(this.doc.answers).length) return false;
    this.go(f?.view || 'sum'); if (f) this.app.stage.scrollTop = f.top;
    return true;
  }
  /** Going aside with a finger shows the next answer or the one before. */
  aside(e) {
    if (e.pointerType !== 'touch' || !e.isPrimary || e.target.closest('input, .alf-wide')) return;
    const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY; let d = 0, on = false;
    const move = (m) => { if (m.pointerId !== e.pointerId) return; d = m.clientX - x0; if (!on && Math.abs(d) > 10 && Math.abs(d) > Math.abs(m.clientY - y0)) on = true; if (on) el.style.transform = `translateX(${d * .6}px)`; };
    const end = (u) => {
      if (u.pointerId !== e.pointerId) return;
      for (const [t, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) removeEventListener(t, f);
      if (!on) return;
      el.style.transform = ''; const by = d < 0 ? 1 : -1, was = this.at; if (u.type === 'pointerup' && Math.abs(d) > 60) this.step(by);
      if (!still()) (this.at !== was ? this.el.lastChild : el).animate([{ transform: `translateX(${this.at !== was ? by * 60 : d * .6}px)`, opacity: this.at !== was ? 0 : 1 }, { transform: 'none', opacity: 1 }], { duration: 170, easing: ui.EASE });
    };
    for (const [t, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) addEventListener(t, f);
  }
  go(view, id) { this.from = id ? { view: this.view, top: this.app.stage.scrollTop } : null; this.view = view; if (id) this.at = id; this.draw(true); this.app.stage.scrollTop = 0; this.el.querySelector('[data-k^="chip:"][aria-checked=true]')?.focus({ preventScroll: true }); }

  draw(fresh) {
    const { doc, app } = this, answers = sums.inTime(doc), n = answers.length, k = document.activeElement?.dataset?.k, had = this.el.contains(document.activeElement), closed = !!doc.form.closed;
    const head = h('header', {}, h('h2', {}, n ? plural(n, 'answer') : 'No answers yet'), h('div', { class: 'actions' },
      !app.readonly && toggle('Taking answers', !closed, (v) => { app.apply(E.setForm(this.doc, { closed: !v }), {}); app.say(v ? 'The form takes answers' : 'The form doesn’t take answers any more'); }, { 'data-k': 'taking' }),
      !app.readonly && n > 0 && button('Take in files', () => app.askAnswers(), 'quiet edge', { 'data-k': 'take' }), n > 0 && tool('out', 'Save the answers as a table', (e) => menu(e.currentTarget, [globalThis.Sheets?.readCsv && ['For Sheets', () => app.giveTable('alsheet'), { keys: '.alsheet', icon: 'table' }], ['For any spreadsheet', () => app.giveTable('csv'), { keys: '.csv', icon: 'page' }]], { right: true }), { 'aria-haspopup': 'menu', 'data-k': 'give' }),
      !app.readonly && n > 0 && tool('more', 'More', (e) => menu(e.currentTarget, [['Delete all answers', () => this.removeAll(), { icon: 'drop' }]], { right: true }), { 'aria-haspopup': 'menu', 'data-k': 'more' })));
    const parts = [head];
    if (closed) parts.push(h('p', { class: 'alf-hint' }, 'Nobody can fill it in on this computer now. Pages that you have sent out don’t know about this. When a file with answers comes back from one, you are asked first.'));
    if (!n) parts.push(this.none()); else {
      const odd = answers.filter(([, a]) => a.left);
      parts.push(chips('How the answers are shown', [['sum', 'Together'], ['one', 'One by one'], ['table', 'Table']], this.view, (v) => this.go(v)));
      if (odd.length && this.view === 'sum') parts.push(h('p', { class: 'alf-hint' }, `In ${plural(odd.length, 'answer')} there is something that has no place in the form as it is now. `, button('Look at the first', () => this.go('one', odd[0][0]), 'alf-link')));
      parts.push(this[`on_${this.view}`](answers));
    }
    this.el.replaceChildren(...parts);
    if (fresh && !still()) this.el.lastChild.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 });
    if (had && k) this.el.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus({ preventScroll: true });
  }
  none() {
    const { app } = this;
    if (app.readonly) return h('p', { class: 'alf-hint' }, 'This version of the form had none.');
    return h('div', { class: 'alf-ways' }, [['screen', `Fill it in on this ${touch() ? 'device' : 'computer'}`, 'One person after another, on the whole screen.', () => app.fillHere()], ['page', 'Save it as a page to send', 'Somebody opens it in a browser on a computer, and it gives them a small file with their answers.', () => app.givePage()], ['take', 'Take in files that came back', touch() ? 'The files that people sent back to you.' : 'You can also drop them anywhere on this form.', () => app.askAnswers()]].map(([i, t, s, act]) => h('button', { type: 'button', onclick: act }, mark(i), h('span', {}, h('strong', {}, t), h('span', {}, s)))));
  }

  // ---- together ---------------------------------------------------------------------------------------------------------------------------

  on_sum(answers) {
    const { doc } = this, box = h('div', { class: 'alf-sums' }), all = sums.questions(doc), pts = sums.points(doc, answers); let out = false;
    if (pts) box.append(h('section', {}, h('h3', {}, 'Points'), h('p', { class: 'alf-hint' }, pts.same ? `Out of ${pts.of}` : `Out of ${pts.of} at most, depending on the way through the form`), this.numbers(pts), this.columns(pts.bars, 'points', answers.length)));
    for (const [id, o] of all) {
      if (o.gone && !out) { out = true; box.append(h('h3', { class: 'alf-out' }, 'Taken out of the form')); }
      const s = sums.sum(doc, id, answers);
      box.append(h('section', { 'data-id': id }, h('h3', {}, s.title), h('p', { class: 'alf-hint' }, s.n === s.of ? `Everybody answered` : `${s.n} of ${s.of} answered`, s.family === 'choice' && s.several ? '. People could choose several' : '', s.right !== undefined && s.n ? `. ${s.right} right, ${share(s.right, s.n)}` : '', s.odd ? `. ${plural(s.odd, 'older answer')} ${s.odd === 1 ? 'doesn’t' : 'don’t'} fit this kind of question` : ''),
        s.n > 0 && this.shape(s), o.gone && !this.app.readonly && button('Put it back into the form', () => { this.app.apply(E.bringBack(this.doc, id), {}); toast('It is a part of the form again', 'Undo', () => this.app.undo()); }, 'quiet edge alf-back', { 'data-k': `${id}:back` })));
    }
    return box;
  }
  shape(s) {
    const { item: o } = s;
    if (s.family === 'choice') return h('div', {}, this.bars(s.bars, s.n), s.others.length > 0 && this.texts(`${s.id}:other`, s.others.map(([text, n]) => ({ text, n })), 'Other'));
    if (s.family === 'scale') return h('div', {}, this.numbers(s.numbers), this.columns(s.bars, o.kind === 'rating' ? 'stars' : 'number', s.n), (o.low || o.high) && o.kind === 'scale' && h('div', { class: 'alf-ends' }, h('span', {}, o.low || ''), h('span', {}, o.high || '')));
    if (s.family === 'number') return h('div', {}, this.numbers(s.numbers), s.bars.length > 1 && this.bars(s.bars, s.n, true));
    if (s.family === 'grid') return this.grid(s);
    return s.family === 'text' ? this.texts(s.id, s.texts) : s.texts.length > 40 ? this.texts(s.id, s.texts) : this.bars(s.texts.map((t) => ({ name: t.text, n: t.n })), s.n, true);
  }
  numbers(x) { return h('dl', { class: 'alf-numbers' }, [['Average', x.average], ['Median', x.middle], ['Lowest', x.least], ['Highest', x.most]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))); }
  /** The whole width stands for everybody who answered, so a bar shows a share and isn't longer than it should be. */
  bars(l, of, tight) {
    return h('ul', { class: `alf-bars${tight ? ' alf-tight' : ''}` }, l.map((b) => { const i = h('i'); i.style.width = `${of ? b.n / of * 100 : 0}%`; return h('li', { class: b.gone ? 'alf-was' : null }, h('span', {}, b.name, b.right && h('b', { class: 'alf-ok', title: 'This one is right' }, mark('check'), h('span', { class: 'alf-live' }, 'Right')), b.gone && h('small', {}, 'not offered any more')), h('div', { 'aria-hidden': 'true' }, i), h('em', {}, String(b.n), h('small', {}, share(b.n, of)))); }));
  }
  /** Columns that stand on zero, one for each number. */
  columns(l, what, of) {
    const top = Math.max(...l.map((b) => b.n), 1);
    return h('ol', { class: 'alf-columns', 'aria-label': `How many gave which ${what}` }, l.map((b) => { const i = h('i'); i.style.height = `${b.n / top * 100}%`; return h('li', { 'aria-label': `${b.name}: ${b.n}, ${share(b.n, of)}` }, h('em', { 'aria-hidden': 'true' }, String(b.n)), h('div', { 'aria-hidden': 'true' }, i), h('span', { 'aria-hidden': 'true' }, b.name)); }));
  }
  texts(key, l, title) {
    const all = this.more.has(key), some = all ? l.slice(0, 2000) : l.slice(0, 6);
    return h('div', { class: 'alf-texts' }, title && h('h4', {}, title), h('ul', {}, some.map((t) => h('li', {}, t.ids?.length === 1 ? h('button', { type: 'button', title: 'See the whole answer', onclick: () => this.go('one', t.ids[0]) }, t.text) : h('span', {}, t.text), t.n > 1 && h('small', {}, `${t.n} times`)))), l.length > some.length && !all && button(`Show all ${l.length}`, () => { this.more.add(key); this.draw(); }, 'quiet edge', { 'data-k': `${key}:all` }), all && l.length > 6 && button('Show fewer', () => { this.more.delete(key); this.draw(); }, 'quiet edge', { 'data-k': `${key}:all` }));
  }
  grid(s) {
    const cell = (n, of) => { const td = h('td', {}, String(n)), part = of ? n / of : 0; td.style.setProperty('--part', `${Math.round(part * 100)}%`); if (part) td.className = 'some'; td.title = share(n, of); return td; };
    return h('div', { class: 'alf-wide', tabindex: '0', role: 'region', 'aria-label': s.title }, h('table', { class: 'alf-counts' }, h('thead', {}, h('tr', {}, h('td'), s.cols.map((c) => h('th', { scope: 'col' }, c.name)))), h('tbody', {}, s.rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.name), r.cells.map((n) => cell(n, r.n)))))));
  }

  // ---- one by one ---------------------------------------------------------------------------------------------------------------------------

  step(by) { const l = sums.inTime(this.doc), i = l.findIndex(([k]) => k === this.at) + by; if (l[i]) { this.at = l[i][0]; this.draw(true); } }
  on_one(answers) {
    const { doc, app } = this; let i = answers.findIndex(([k]) => k === this.at); if (i < 0) i = Math.min(this.last ?? answers.length - 1, answers.length - 1);
    this.last = i; const [id, a] = answers[i]; this.at = id;
    const all = sums.questions(doc), got = doc.form.quiz && all.some(([, o]) => !o.gone && Forms.isScored(o)) && Forms.score(doc, a.in);
    const pick = h('input', { class: 'alf-line alf-num', inputmode: 'numeric', value: String(i + 1), 'aria-label': `Which answer, from 1 to ${answers.length}`, 'data-k': 'which', onchange: () => { const n = Math.max(1, Math.min(answers.length, parseInt(pick.value, 10) || i + 1)); this.at = answers[n - 1][0]; this.draw(true); }, onfocus: () => pick.select() });
    pick.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick.blur(); });
    return h('div', { class: 'alf-single', onpointerdown: (e) => this.aside(e) }, h('div', { class: 'alf-row alf-nav' }, tool('back', 'The one before', () => this.step(-1), { disabled: i === 0, 'data-k': 'before' }), pick, h('span', {}, `of ${answers.length}`), tool('next', 'The next one', () => this.step(1), { disabled: i === answers.length - 1, 'data-k': 'after' }), h('span', { class: 'alf-gap' }), !app.readonly && tool('drop', 'Delete this answer', () => this.remove(id), { 'data-k': 'remove' })),
      h('p', { class: 'alf-hint' }, when(a.at), a.how === 'file' ? ', from a file' : `, on this ${touch() ? 'device' : 'computer'}`, got ? `. ${got.got} of ${plural(got.of, 'point')}` : ''),
      h('dl', { class: 'alf-given' }, all.filter(([q, o]) => !o.gone || a.in[q] !== undefined).map(([q, o]) => { const v = a.in[q], ok = got && Forms.isScored(o) && v !== undefined ? Forms.isRight(o, v) : null; return h('div', {}, h('dt', {}, titleOf(o), o.gone && h('small', {}, 'taken out of the form')), h('dd', { class: v === undefined ? 'alf-faint' : null }, v === undefined ? 'No answer' : o.kind === 'rating' && typeof v === 'number' ? `${v} of ${plural(Forms.scaleOf(o)[1], 'star')}` : inWords(o, v), ok !== null && h('b', { class: ok ? 'alf-ok' : 'alf-no' }, ok ? 'Right' : 'Not right'))); })),
      a.left && h('div', { class: 'alf-left' }, h('h4', {}, 'What has no place in the form as it is now'), h('dl', { class: 'alf-given' }, Object.values(a.left).map(([q, t]) => h('div', {}, h('dt', {}, q), h('dd', {}, t))))));
  }
  remove(id) { this.app.apply(E.removeAnswers(this.doc, [id]), {}); toast('The answer is deleted', 'Undo', () => this.app.undo()); }
  removeAll() {
    const ids = Object.keys(this.doc.answers), box = dialog('Delete all answers?', h('p', {}, `${plural(ids.length, 'answer')} will be gone from this form. You can undo it for as long as the form is open, and older versions of the file still have them.`), [button('Keep them', () => box.close(), 'quiet', { autofocus: true }), button('Delete them', () => { box.close(); this.app.apply(E.removeAnswers(this.doc, ids), {}); toast('All answers are deleted', 'Undo', () => this.app.undo()); }, 'solid danger')]);
  }

  // ---- a table ---------------------------------------------------------------------------------------------------------------------------------

  on_table() {
    const { cols, rows } = sums.table(this.doc), some = rows.slice(0, this.rows), { app } = this;
    return h('div', {}, h('div', { class: 'alf-wide alf-all', tabindex: '0', role: 'region', 'aria-label': 'All answers' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'alf-live' }, 'Which one')), cols.map((c) => h('th', { scope: 'col', class: c.kind === 'number' ? 'n' : null }, c.title)))),
      h('tbody', {}, some.map((r, i) => h('tr', { onclick: (e) => { if (!e.target.closest('button') && !String(getSelection())) this.go('one', r.id); } }, h('th', { scope: 'row' }, button(String(i + 1), () => this.go('one', r.id), 'alf-link', { 'aria-label': `See answer ${i + 1}` }), !app.readonly && tool('close', `Delete answer ${i + 1}`, () => this.remove(r.id), { class: 'alf-tool alf-small' })), r.cells.map((v, k) => h('td', { class: cols[k].kind === 'number' ? 'n' : null }, String(cols[k].kind === 'moment' ? v.slice(0, 16) : v)))))))),
      rows.length > some.length && button(`Show ${Math.min(200, rows.length - some.length)} more of ${rows.length}`, () => { this.rows += 200; this.draw(); }, 'quiet edge alf-back', { 'data-k': 'rows' }));
  }
}
Object.assign(Forms, { Results, whenWords: when });
})();
