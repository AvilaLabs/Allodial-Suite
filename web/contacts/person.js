// One person: how they are shown, and the form to change them.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, { mark, round, button, avatar, menu, dialog, toast, upper, dateSaid, phoneSaid, marked, copy, still, touch, EASE } = C.ui;
const { KINDS, PARTS } = F;
const TITLE = { tel: 'Phone', mail: 'Email', addr: 'Address', web: 'Website', chat: 'Message', date: 'Date', rel: 'Relation', work: 'Work', own: 'Own field' }, ICONS = { tel: 'phone', mail: 'mail', addr: 'home', web: 'web', chat: 'chat', date: 'date', rel: 'rel', work: 'work', own: 'own' };
const NAMES = { prefix: 'Title', first: 'First name', middle: 'Middle name', last: 'Last name', suffix: 'After the name', nick: 'Nickname', firstSound: 'First name, how it sounds', middleSound: 'Middle name, how it sounds', lastSound: 'Last name, how it sounds', as: 'Show as' };
const PART = { street: 'Street', more: 'Second line', box: 'PO box', city: 'City', region: 'State or region', code: 'Postal code', country: 'Country', company: 'Company', department: 'Department', title: 'Job title', sound: 'Company, how it sounds' };
const digitsOf = (s) => { const n = C.finding.number(s); return (n.all ? '+' : '') + n.digits + (n.ext ? `,${n.ext}` : ''); };

// ---- showing ---------------------------------------------------------------------------------------------------------------------------

/** Links that only do something when somebody clicks them. */
const LINK = {
  tel: (v) => (/\d{2}/.test(v) ? `tel:${digitsOf(v)}` : null),
  mail: (v) => (/^[^\s@?&:]+@[^\s@?&]+$/.test(v) ? `mailto:${encodeURI(v)}` : null),
  web: F.linkOf,
  text: (v) => (/\d{2}/.test(v) ? `sms:${digitsOf(v)}` : null),
};
function link(kind, v, ...content) {
  const to = LINK[kind]?.(v);
  return to ? h('a', { href: to, ...(kind === 'web' && { target: '_blank', rel: 'noopener noreferrer' }) }, ...content) : h('span', {}, ...content);
}
const line = (kind, x) => (kind === 'addr' ? F.addressLines(x.value).join('\n') : kind === 'work' ? [x.value.title, x.value.department, x.value.company].filter(Boolean).join(', ') : kind === 'date' ? dateSaid(x.value) : kind === 'tel' ? phoneSaid(x.value) : x.value);

function show(app, p) {
  const ro = app.book.readonly, names = app.book.doc.labels, w = p.work[0]?.value, words = null;
  const put = (change, what) => app.change({ people: [F.with(app.book.get(p.id), change)] }, { what });
  const box = h('div', { class: 'alc-person' });
  if (p.gone) {
    const into = p.into && app.book.get(p.into);
    box.append(h('div', { class: 'alc-bar' }, h('span', {}, into ? ['Joined with ', h('button', { type: 'button', class: 'alc-link', onclick: () => app.go({ kind: 'all' }, into.id) }, F.nameOf(into)), '. '] : 'Deleted. ', `Kept for ${app.left(p)}.`), !ro && h('span', { class: 'alc-bar-do' }, button('Restore', () => app.restore([p.id]), 'quiet edge'), button('Delete for good', () => app.erase([p.id])))));
  }
  const name = F.nameOf(p), sound = F.soundOf(p.name);
  box.append(h('header', { class: 'alc-top' }, avatar(p, 'large'), h('div', { class: 'alc-who' },
    h('h1', { dir: 'auto', tabindex: '-1' }, name || h('i', {}, 'No name'), p.name.nick && name !== p.name.nick && h('small', {}, ` “${p.name.nick}”`)), sound && h('p', { class: 'alc-sound' }, sound),
    p.name.as && F.composed(p.name) && F.composed(p.name) !== p.name.as && h('p', {}, F.composed(p.name)),
    w && !F.isCompany(p) && h('p', { dir: 'auto' }, [w.title, w.company].filter(Boolean).join(', ') || w.department),
    p.labels.length > 0 && h('div', { class: 'alc-chips' }, p.labels.map((l) => h('button', { type: 'button', class: 'alc-chip', onclick: () => app.go({ kind: 'label', label: l }) }, names.get(l).name))))));
  const doing = [];
  if (!p.gone) { // the two things most people come for
    const act = (kind, icon, text, how = kind) => { const all = p[kind].filter((x) => LINK[how](x.value)); if (!all.length) return; if (all.length === 1) doing.push(h('a', { class: 'quiet edge alc-with', href: LINK[how](all[0].value) }, mark(icon), text)); else doing.push(h('button', { type: 'button', class: 'quiet edge alc-with', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, all.map((x) => [x.value + (x.label ? `, ${x.label}` : ''), () => { const a = h('a', { href: LINK[how](x.value) }); a.click(); }])) }, mark(icon), text)); };
    act('tel', 'phone', 'Call'); if (touch()) act('tel', 'chat', 'Text', 'text'); act('mail', 'mail', 'Write');
    if (!touch() || doing.length < 3) doing.push(h('button', { type: 'button', class: 'quiet edge alc-with', onclick: () => app.qr(p.id) }, mark('qr'), 'QR code'));
    box.append(h('div', { class: 'alc-doing' }, doing));
  }
  const fields = h('dl', { class: 'alc-fields' });
  const field = (icon, label, value, text) => fields.append(h('div', { class: 'alc-field' }, h('dt', {}, mark(icon), h('span', { dir: 'auto' }, label)), h('dd', { dir: 'auto' }, value, text && h('button', { type: 'button', class: 'alc-copy', 'aria-label': `Copy ${text.slice(0, 80)}`, title: 'Copy', onclick: () => copy(text) }, mark('copy')))));
  for (const kind of ['tel', 'mail', 'chat', 'addr', 'web', 'date', 'rel', 'work', 'own']) for (const [i, x] of p[kind].entries()) {
    if (kind === 'work' && i === 0 && !x.label && !x.value.department && !x.value.sound && !F.isCompany(p)) continue; // that is under the name already
    const said = line(kind, x);
    if (!said && !x.label) continue;
    field(ICONS[kind], upper(x.label || TITLE[kind]), kind === 'date' ? h('span', {}, said, when(x)) : link(kind, x.value, said), ['date', 'rel'].includes(kind) ? null : kind === 'tel' ? x.value : said);
  }
  if (p.note) field('note', 'Note', h('span', { class: 'alc-note' }, p.note), p.note);
  if (fields.children.length) box.append(fields);
  for (const [k, v] of p.also) box.append(h('div', { class: 'alc-bar alc-also' }, h('span', {}, `Changed on two ${touch() ? 'devices' : 'computers'}. ${NAMES[k]} could also be `, h('b', {}, v), '.'), !ro && h('span', { class: 'alc-bar-do' }, button('Use this', () => put({ name: { ...p.name, [k]: v }, also: p.also.filter((x) => !(x[0] === k && x[1] === v)) }, 'the name'), 'quiet edge'), button('Leave it out', () => put({ also: p.also.filter((x) => !(x[0] === k && x[1] === v)) }, 'the name')))));
  if (p.vcard.length) box.append(h('details', { class: 'alc-more' }, h('summary', {}, `${C.given.count(p.vcard.length, 'field')} from another program`), h('p', {}, 'Contacts keeps them and writes them out again.'), h('pre', {}, p.vcard.map((s) => (s.length > 300 ? `${s.slice(0, 300)}…` : s)).join('\n'))));
  return box;
}
function when(x) {
  const d = F.dateOf(x.value); if (!d?.y || !d.d) return null;
  const now = new Date(), years = now.getFullYear() - d.y - (now.getMonth() + 1 < d.m || (now.getMonth() + 1 === d.m && now.getDate() < d.d) ? 1 : 0);
  return years > 0 && years < 130 ? h('small', {}, C.finding.fold(x.label) === 'birthday' ? `${years} years old` : `${years} ${years === 1 ? 'year' : 'years'} ago`) : null;
}

// ---- the form ------------------------------------------------------------------------------------------------------------------------------

/** One line of typing. What is typed goes into the book at once, and all of it is one step to undo. */
class Form {
  constructor(app, person, fresh) {
    Object.assign(this, { app, book: app.book, id: person.id, start: person, fresh, key: `form ${F.newId(6)}`, rows: [], names: new Map() });
    this.names0 = new Set(['first', 'last']); for (const k of F.NAME) if (person.name[k] && k !== 'order') this.names0.add(k);
    this.face = h('button', { type: 'button', class: 'alc-face-edit', 'aria-label': 'Picture', 'aria-haspopup': 'menu', onclick: (e) => this.picture(e.currentTarget) });
    this.nameBox = h('div', { class: 'alc-names' }); this.list = h('div', { class: 'alc-rows' }); this.more = h('div', { class: 'alc-add' });
    this.note = h('textarea', { rows: '2', 'aria-label': 'Note', placeholder: 'Note', dir: 'auto', class: 'alc-in' });
    this.noteRow = h('div', { class: 'alc-line' }, mark('note'), this.note);
    this.el = h('form', { class: 'alc-form', autocomplete: 'off', onsubmit: (e) => { e.preventDefault(); this.app.done(); } }, h('header', { class: 'alc-top' }, this.face, this.nameBox), this.list, this.noteRow, this.more);
    this.note.addEventListener('input', (e) => { const now = this.p.note, was = this.noted ?? now; this.noted = this.note.value; this.grow(); this.write({ note: now === was ? this.note.value : C.merging.note(was, this.note.value, now) }); if (!e.isComposing) this.refresh(); });
    this.note.addEventListener('compositionend', () => setTimeout(() => this.refresh())); this.note.addEventListener('compositionstart', () => { this.composing = true; }); this.note.addEventListener('compositionend', () => { this.composing = false; });
    this.el.addEventListener('paste', (e) => { const s = e.clipboardData?.getData('text/plain') || ''; if (e.target !== this.note && C.signature.worth(s)) { e.preventDefault(); this.app.paste(s); } });
    this.el.addEventListener('focusout', () => setTimeout(() => this.book.get(this.id) && this.refresh(), 0));
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing) { e.preventDefault(); if (e.ctrlKey || e.metaKey) this.app.done(); else this.step(e.target); } });
    this.drawNames(); this.drawRows(); this.drawNote(); this.drawFace(); this.drawMore();
  }
  get p() { return this.book.get(this.id) || this.start; }
  /** Enter goes on to the next line, and from the last one it finishes. */
  step(from) { const all = [...this.el.querySelectorAll('input:not([type=file]), textarea')].filter((x) => x.offsetParent), i = all.indexOf(from); if (all[i + 1]) all[i + 1].focus(); else this.app.done(); }
  empty(p) { return !F.nameOf(p) && !p.note && !p.pics.length && !KINDS.some((k) => p[k].some((x) => !F.isEmpty(x.value))); }
  write(change, what) {
    const p = F.with(this.p, change);
    if (!this.book.get(this.id) && this.empty(p)) { this.start = p; return; }
    this.own = true; this.app.change({ people: [p] }, { what: what || (this.fresh ? 'adding somebody' : `editing ${F.nameOf(this.start) || 'somebody'}`), key: this.key, form: true }); this.own = false;
    this.drawFace();
  }

  // Names
  drawNames() {
    const n = this.p.name, order = ['prefix', ...(F.familyFirst(n) ? ['last', 'first', 'middle'] : ['first', 'middle', 'last']), 'suffix', 'nick', 'as', 'firstSound', 'middleSound', 'lastSound'], focus = document.activeElement?.dataset?.name;
    this.names.clear();
    this.nameBox.replaceChildren(...order.filter((k) => this.names0.has(k)).map((k) => {
      const i = h('input', { class: 'alc-in', value: n[k] || '', placeholder: NAMES[k], 'aria-label': NAMES[k], 'data-name': k, autocapitalize: k === 'as' ? 'sentences' : 'words', enterkeyhint: 'next', dir: 'auto', maxlength: '400', spellcheck: 'false' });
      i.shown = n[k] || '';
      i.addEventListener('input', () => { const p = this.p, was = p.name[k] || '', also = p.also.filter((x) => !(x[0] === k && x[1] === i.shown)); if (was && was !== i.shown) also.push([k, was]); i.shown = F.line(i.value); this.write({ name: { ...p.name, [k]: i.value }, also }); });
      this.names.set(k, i);
      return i;
    }));
    if (focus) this.names.get(focus)?.focus();
  }
  /** A name typed whole into the first field is cut into its parts when somebody goes on. */
  split() { const i = this.names.get('first'), n = this.p.name; if (!i || n.last || !/\s/.test(i.value.trim())) return; const s = F.splitName(i.value); if (!s.last) return; for (const k of Object.keys(s)) this.names0.add(k); this.write({ name: { ...n, ...s } }); this.drawNames(); }

  // Rows
  drawRows() {
    const p = this.p; this.rows = [];
    const order = ['work', 'tel', 'mail', 'chat', 'addr', 'web', 'date', 'rel', 'own'];
    for (const kind of order) for (const x of p[kind]) this.rows.push(this.row(kind, x));
    if (this.fresh || F.isEmpty(p.name)) for (const kind of ['work', 'tel', 'mail']) if (!p[kind].length) this.rows.push(this.row(kind, { id: F.itemId(), label: kind === 'tel' ? 'mobile' : '', value: PARTS[kind] ? {} : '' }));
    this.rows.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    this.list.replaceChildren(...this.rows.map((r) => r.el));
  }
  row(kind, x) {
    const r = { kind, id: x.id, label: x.label, value: x.value, touched: false }, changed = () => { r.touched = true; r.value = r.get(); this.writeKind(kind); this.drawMore(); };
    let field;
    if (PARTS[kind]) {
      const inputs = new Map(), keys = kind === 'addr' ? ['street', 'more', 'box', 'code', 'city', 'region', 'country'] : ['company', 'title', 'department', 'sound'], always = kind === 'addr' ? ['street', 'code', 'city', 'region', 'country'] : ['company', 'title'];
      field = h('div', { class: `alc-parts alc-${kind}` });
      const put = () => { for (const k of keys) { const v = r.value[k] || '', i = inputs.get(k); if (i) { if (i.value !== v) i.value = v; } else if (v || always.includes(k)) { const e = h(k === 'street' ? 'textarea' : 'input', { class: `alc-in part-${k}`, placeholder: PART[k], 'aria-label': PART[k], dir: 'auto', maxlength: '1000', rows: k === 'street' ? '1' : null }); e.value = v; e.addEventListener('input', changed); inputs.set(k, e); } } field.replaceChildren(...keys.filter((k) => inputs.has(k)).map((k) => inputs.get(k))); };
      r.set = (v) => { r.value = v; put(); };
      r.get = () => { const v = { ...r.value }; for (const [k, i] of inputs) if (i.value.trim()) v[k] = i.value; else delete v[k]; return v; };
      r.first = () => inputs.get(keys[0]); put();
    } else if (kind === 'date') {
      const day = h('input', { class: 'alc-in alc-day', inputmode: 'numeric', maxlength: '2', placeholder: 'Day', 'aria-label': 'Day' }), year = h('input', { class: 'alc-in alc-year', inputmode: 'numeric', maxlength: '4', placeholder: 'Year', 'aria-label': 'Year, if you know it' }), free = h('input', { class: 'alc-in', 'aria-label': 'Date', maxlength: '200' });
      const month = h('select', { class: 'alc-in alc-month', 'aria-label': 'Month' }, h('option', { value: '' }, 'Month'), Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1 }, new Intl.DateTimeFormat(C.ui.locale(), { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, i, 1)))));
      const first = new Intl.DateTimeFormat(C.ui.locale()).formatToParts(0).find((x) => x.type === 'day' || x.type === 'month').type, warn = h('small', { class: 'alc-warn', role: 'status', hidden: true }, 'There is no such day');
      field = h('div', { class: 'alc-date' });
      r.set = (v) => { r.value = v; const d = F.dateOf(v); if (v && !d) { free.value = v; field.replaceChildren(free); } else { day.value = d?.d || ''; month.value = d?.m || ''; year.value = d?.y || ''; field.replaceChildren(...(first === 'day' ? [day, month] : [month, day]), year, warn); } };
      r.get = () => {
        if (free.isConnected) return free.value;
        const n = (i) => (/^\d+$/.test(i.value.trim()) ? +i.value : undefined), got = { d: n(day), m: +month.value || undefined, y: n(year) }, s = got.y && String(got.y).length < 4 && got.y < 1000 ? '' : F.dateText(got.m ? got : { y: got.y }), good = s && F.dateOf(s) && (!got.d || got.m);
        warn.hidden = !!good || !(got.d && got.m) || (got.y && got.y < 1000);
        return good ? s : r.value && !day.value && !month.value && !year.value ? '' : r.value;
      };
      for (const i of [day, month, year, free]) i.addEventListener('input', changed);
      r.first = () => field.firstChild; r.set(x.value);
    } else {
      const type = { tel: 'tel', mail: 'email', web: 'url' }[kind]; let e;
      field = e = h(kind === 'own' ? 'textarea' : 'input', { class: 'alc-in', type: 'text', inputmode: type, enterkeyhint: 'next', autocapitalize: ['mail', 'web', 'chat'].includes(kind) ? 'none' : kind === 'rel' ? 'words' : null, rows: kind === 'own' ? '1' : null, placeholder: { tel: 'Phone', mail: 'Email', web: 'Website', chat: 'Name or number there', rel: 'Name', own: 'Value' }[kind], 'aria-label': TITLE[kind], dir: ['tel', 'mail', 'web'].includes(kind) ? 'ltr' : 'auto', maxlength: '4000', spellcheck: 'false' });
      e.value = x.value; e.addEventListener('input', changed); r.set = (v) => { r.value = v; if (e.value !== v) e.value = v; }; r.get = () => e.value; r.first = () => e;
    }
    r.labels = this.label(kind, r, changed);
    r.el = h('div', { class: `alc-line kind-${kind}`, 'data-kind': kind }, mark(ICONS[kind]), field, kind !== 'work' && r.labels, h('button', { type: 'button', class: 'round alc-out', 'aria-label': `Take out ${TITLE[kind].toLowerCase()}`, title: 'Take out', onclick: () => { const next = r.el.nextElementSibling || r.el.previousElementSibling; this.rows = this.rows.filter((o) => o !== r); r.el.remove(); this.writeKind(kind, r.id); this.drawMore(); (next?.querySelector('input, textarea') || this.more.querySelector('button'))?.focus(); } }, mark('close')));
    return r;
  }
  /** The labels to choose from, and one of your own. */
  label(kind, r, changed) {
    const hold = h('span', { class: 'alc-label' }), used = new Set(); for (const p of this.book.doc.people.values()) { for (const x of p[kind]) if (x.label && !C.LABELS[kind].includes(x.label)) used.add(x.label); if (used.size > 12) break; }
    const choose = () => {
      const all = [...C.LABELS[kind], ...used], s = h('select', { class: 'alc-in', 'aria-label': `Label of this ${TITLE[kind].toLowerCase()}` }, h('option', { value: '' }, 'No label'), all.map((l) => h('option', { value: l }, upper(l))), r.label && !all.includes(r.label) && h('option', { value: r.label }, r.label), h('option', { value: '\n' }, 'Your own…'));
      s.value = r.label;
      s.addEventListener('change', () => { if (s.value === '\n') { type(true); return; } r.label = s.value; changed(); });
      hold.replaceChildren(s);
    };
    const type = (focus) => { const i = h('input', { class: 'alc-in', placeholder: 'Label', 'aria-label': `Your own label for this ${TITLE[kind].toLowerCase()}`, value: focus ? '' : r.label, maxlength: '200' }); i.addEventListener('input', () => { r.label = F.line(i.value, F.LIMIT.label); changed(); }); hold.replaceChildren(i); if (focus) i.focus(); };
    hold.set = (l) => { if (r.label === l && hold.firstChild) return; r.label = l; if (kind === 'own') type(); else choose(); };
    if (kind === 'own') type(); else choose();
    return hold;
  }
  writeKind(kind, out) {
    const now = this.p[kind], by = new Map(now.map((x) => [x.id, x])), mine = this.rows.filter((r) => r.kind === kind), ids = new Set(mine.map((r) => r.id)), list = [];
    for (const r of mine) if (!F.isEmpty(F.value(kind, r.value))) list.push({ ...by.get(r.id), id: r.id, label: r.label, value: r.value });
    for (const x of now) if (!ids.has(x.id) && x.id !== out) list.push(x); // somebody else added it and it isn't shown yet
    this.write({ [kind]: list });
  }
  add(kind, label) {
    const all = C.LABELS[kind], used = this.rows.filter((r) => r.kind === kind).map((r) => r.label), r = this.row(kind, { id: F.itemId(), label: label ?? (kind === 'own' ? '' : all.find((l) => !used.includes(l)) || ''), value: PARTS[kind] ? {} : '' });
    const i = this.rows.findLastIndex((o) => o.kind === kind);
    if (i >= 0) { this.rows[i].el.after(r.el); this.rows.splice(i + 1, 0, r); } else { this.rows.push(r); this.list.append(r.el); }
    if (!still()) r.el.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE });
    (kind === 'own' ? r.labels.querySelector('input') : r.first())?.focus(); r.el.scrollIntoView({ block: 'nearest' });
    this.drawMore();
  }
  /** Everything else is one step away. */
  drawMore() {
    const born = this.rows.some((r) => r.kind === 'date' && r.label === 'birthday'), chip = (text, act) => h('button', { type: 'button', class: 'alc-chip', onclick: act }, mark('add'), text), noted = !this.noteRow.hidden;
    const l = [chip('Phone', () => this.add('tel')), chip('Email', () => this.add('mail')), chip('Address', () => this.add('addr')), born ? chip('Date', () => this.add('date')) : chip('Birthday', () => this.add('date', 'birthday')), chip('Website', () => this.add('web')), !noted && chip('Note', () => { this.noteRow.hidden = false; this.drawMore(); this.note.focus(); }),
      h('button', { type: 'button', class: 'alc-chip', 'aria-haspopup': 'menu', onclick: (e) => menu(e.currentTarget, [['Message', () => this.add('chat'), { icon: 'chat' }], ['Relation', () => this.add('rel'), { icon: 'rel' }], !this.rows.some((r) => r.kind === 'work') ? ['Company', () => this.add('work'), { icon: 'work' }] : ['Another company', () => this.add('work'), { icon: 'work' }], this.rows.some((r) => r.kind === 'work') && ['Department', () => this.part('work', 'department'), { icon: 'work' }], this.rows.some((r) => r.kind === 'addr') && ['Second line of the address', () => this.part('addr', 'more'), { icon: 'home' }], ['A field of your own', () => this.add('own'), { icon: 'own' }], null, 'Name', ...F.NAME.filter((k) => k !== 'order' && !k.endsWith('Sound') && !this.names0.has(k)).map((k) => [NAMES[k], () => { this.names0.add(k); this.drawNames(); this.names.get(k).focus(); }]), !(this.names0.has('firstSound') && this.names0.has('lastSound')) && ['How the name sounds', () => { this.names0.add('firstSound').add('lastSound'); this.drawNames(); this.names.get(F.familyFirst(this.p.name) ? 'lastSound' : 'firstSound').focus(); }], ['Last name comes first', () => { this.write({ name: { ...this.p.name, order: F.familyFirst(this.p.name) ? 'first' : 'last' } }); this.drawNames(); }, { check: F.familyFirst(this.p.name) }], null, 'Labels', ...this.app.labelEntries([this.p], (labels) => this.write({ labels }))]) }, mark('more'), 'More'),
      h('button', { type: 'button', class: 'alc-chip', onclick: () => this.app.paste('') }, mark('paste'), 'Paste an address or signature')];
    this.more.replaceChildren(...l.filter(Boolean));
  }
  part(kind, k) { const r = this.rows.findLast((x) => x.kind === kind); r.set({ ...r.get(), [k]: r.value[k] || ' ' }); const i = r.el.querySelector(`.part-${k}`); i.value = i.value.trim(); delete r.value[k]; i.focus(); }
  grow() { this.note.style.height = 'auto'; this.note.style.height = `${this.note.scrollHeight + 2}px`; }
  drawNote() { const n = this.p.note; this.noteRow.hidden = !n; this.note.value = this.noted = n; requestAnimationFrame(() => this.grow()); }
  drawFace() { const k = F.nameOf(this.p) + (this.p.pics[0] ? F.picName(this.p.pics[0]) : ''); if (this.faced === k) return; this.faced = k; this.face.replaceChildren(avatar(this.p, 'large'), h('span', { class: 'alc-camera' }, mark('camera'))); }
  picture(near) {
    const p = this.p, choose = () => this.app.choosePicture((pic) => this.write({ pics: [pic, ...this.p.pics.slice(1)] }));
    if (!p.pics.length) { choose(); return; }
    menu(near, [['Choose another picture', choose, { icon: 'camera' }], ...p.pics.slice(1).map((x, i) => [`Use the ${['second', 'third', 'fourth', 'fifth'][i] || 'next'} picture`, () => this.write({ pics: [x, ...p.pics.filter((y) => y !== x)] })]), ['Take the picture out', () => this.write({ pics: p.pics.slice(1) }), { icon: 'bin' }]]);
  }

  /** Something changed, here or on another computer. What somebody is typing in stays under their fingers. */
  refresh() {
    if (this.own || !this.el.isConnected) return;
    const p = this.p, focus = document.activeElement;
    for (const k of F.NAME) if (k !== 'order' && p.name[k] && !this.names0.has(k)) { this.names0.add(k); this.renamed = true; }
    if (this.renamed) { this.renamed = false; this.drawNames(); }
    for (const [k, i] of this.names) { const v = p.name[k] || ''; if (F.line(i.value) === v) { i.shown = v; continue; } if (i === focus && p.also.some((x) => x[0] === k && x[1] === F.line(i.value))) continue; i.value = i.shown = v; }
    if (this.note !== focus && this.note.value !== p.note) this.drawNote(); else if (this.note === focus && this.note.value !== p.note && !this.composing) {
      const old = this.note.value, to = p.note, s = this.note.selectionStart; let a = 0; while (a < old.length && a < to.length && old[a] === to[a]) a++; let b = 0; while (b < old.length - a && b < to.length - a && old[old.length - 1 - b] === to[to.length - 1 - b]) b++;
      const at = s <= a ? s : s >= old.length - b ? s + to.length - old.length : Math.min(s, to.length); this.note.value = this.noted = to; this.note.setSelectionRange(at, at); this.grow();
    }
    for (const kind of KINDS) {
      const have = new Map(p[kind].map((x) => [x.id, x]));
      for (const r of this.rows.filter((o) => o.kind === kind)) {
        let x = have.get(r.id); const mine = JSON.stringify(F.value(kind, r.value));
        if (x && r.touched && JSON.stringify(x.value) !== mine) { const other = p[kind].find((o) => o.id.startsWith(`${r.id.split('--')[0]}--`) && JSON.stringify(o.value) === mine); if (other) { r.id = other.id; x = other; } } // two wrote something here, and what was typed here has got a place of its own
        if (x) { have.delete(r.id); if (JSON.stringify(x.value) !== mine && !(kind === 'date' && r.el.contains(focus))) r.set(x.value); if (x.label !== r.label && !r.labels.contains(focus)) r.labels.set(x.label); } else if (!F.isEmpty(F.value(kind, r.value)) && !r.el.contains(focus)) { r.el.remove(); this.rows = this.rows.filter((o) => o !== r); }
      }
      for (const x of have.values()) { const r = this.row(kind, x), i = this.rows.findLastIndex((o) => o.kind === kind); if (i >= 0) { this.rows[i].el.after(r.el); this.rows.splice(i + 1, 0, r); } else { this.rows.push(r); this.list.append(r.el); } }
    }
    this.drawFace();
  }
}
C.person = { show, Form, LINK, TITLE, ICONS, NAMES, PART, line };
})();
