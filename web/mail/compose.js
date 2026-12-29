// Writing a mail. What is typed is kept as a draft from the first letter on, and it only goes out when somebody presses Send.
'use strict';

(() => {
const { pic, round, button, size, nameOf, key } = Mail.ui, R = Mail.rich, LARGEST = 18e6;
const ADDRESS = /^[^\s<>"(),;:@]+@(?:[^\s<>"(),;:@.]+\.)+[^\s<>"(),;:@.]{2,}$/;
/** An address as it can go out. Names of servers with other letters are written the way servers know them. */
Mail.address = (s) => {
  s = s.trim();
  if (!ADDRESS.test(s)) return null;
  const [who, host] = s.split('@');
  let to;
  try { to = new URL(`http://${host}`).hostname; } catch { return null; }
  return /^[\x21-\x7e]+$/.test(who) && /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/i.test(to) ? `${who}@${to}` : null;
};
/** "Bo <bo@example.com>, cy@example.net" as pairs, and what isn't an address. */
Mail.peopleIn = (s) => {
  const good = [], bad = [];
  for (const x of s.match(/(?:"[^"]*"|[^,;\n"])+/g) || []) {
    const m = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(x), a = Mail.address(m ? m[2] : x), name = (m?.[1] || '').replace(/^["']|["']$/g, '').trim();
    if (a) good.push(name ? [a, name] : [a]); else if (x.trim()) bad.push(x.trim());
  }
  return { good, bad };
};

/** The field for addresses, with those that are in it as small pieces. */
class People {
  constructor(writer, name, list) {
    Object.assign(this, { writer, name, list: [...list] });
    this.input = h('input', { type: 'text', 'aria-label': name, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list' });
    this.pieces = h('span', { class: 'almail-pieces' });
    this.el = h('div', { class: 'almail-row almail-peoplerow' }, h('span', { class: 'almail-rowname' }, name), h('div', { class: 'almail-field' }, this.pieces, this.input));
    this.el.addEventListener('click', (e) => { if (!e.target.closest('button')) this.input.focus(); });
    this.input.addEventListener('input', () => { if (/[,;\n]/.test(this.input.value) || /\S+@\S+\s$/.test(this.input.value)) this.take(); else this.suggest(); writer.changed(); });
    this.input.addEventListener('paste', () => setTimeout(() => { if (/[,;\n]|>\s*$/.test(this.input.value)) this.take(); }));
    this.input.addEventListener('blur', () => setTimeout(() => { if (!this.el.contains(document.activeElement)) this.take(); }, 120));
    this.input.addEventListener('keydown', (e) => {
      const open = this.found?.length, mod = e.ctrlKey || e.metaKey;
      if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); this.at = (this.at + (e.key === 'ArrowDown' ? 1 : -1) + open) % open; this.mark(); }
      else if (open && (e.key === 'Enter' || e.key === 'Tab') && !mod) { e.preventDefault(); this.add([this.found[this.at]]); }
      else if (e.key === 'Enter' && !mod) { e.preventDefault(); this.take(); }
      else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); this.hide(); }
      else if (e.key === 'Backspace' && !this.input.value && this.list.length) { this.list.pop(); this.draw(); writer.changed(); }
    });
    this.draw();
  }
  new(l) { return l.filter(([a]) => !this.list.some(([b]) => b.toLowerCase() === a.toLowerCase())); }
  take() { const { good, bad } = Mail.peopleIn(this.input.value); this.list.push(...this.new(good)); this.input.value = bad.join(', '); if (good.length) { this.draw(); this.writer.changed(); } this.el.classList.toggle('bad', bad.length > 0); this.hide(); return !bad.length; }
  add(l) { this.input.value = ''; this.list.push(...this.new(l)); this.hide(); this.draw(); this.writer.changed(); this.input.focus(); }
  draw() { this.pieces.replaceChildren(...this.list.map((p, i) => h('span', { class: 'almail-piece', title: p[0] }, h('span', {}, nameOf(p)), h('button', { type: 'button', 'aria-label': `Take ${p[0]} out`, onclick: () => { this.list.splice(i, 1); this.draw(); this.writer.changed(); this.input.focus(); } }, pic('close'))))); }
  async suggest() {
    const q = this.input.value.trim(), mark = (this.asked = {});
    if (!q) return this.hide();
    const l = await this.writer.app.suggest(q);
    if (this.asked !== mark || document.activeElement !== this.input) return;
    this.found = this.new(l).slice(0, 7); this.at = 0;
    if (!this.found.length) return this.hide();
    const id = `almail-s${this.name}`;
    this.drop ??= h('div', { class: 'popup menu almail-suggest', role: 'listbox', id });
    this.drop.replaceChildren(...this.found.map(([a, n], i) => h('button', { type: 'button', role: 'option', id: `${id}${i}`, tabindex: -1, onpointerdown: (e) => { e.preventDefault(); if (e.pointerType !== 'touch') this.add([[a, n].filter(Boolean)]); }, onclick: () => { if (this.found) this.add([[a, n].filter(Boolean)]); } }, n || a, n ? h('small', {}, a) : null)));
    this.el.append(this.drop);
    this.input.setAttribute('aria-expanded', 'true'); this.input.setAttribute('aria-controls', id);
    this.mark();
  }
  mark() { [...this.drop.children].forEach((b, i) => { b.classList.toggle('at', i === this.at); b.setAttribute('aria-selected', String(i === this.at)); }); this.input.setAttribute('aria-activedescendant', `almail-s${this.name}${this.at}`); }
  hide() { this.asked = null; this.found = null; this.drop?.remove(); this.input.setAttribute('aria-expanded', 'false'); this.input.removeAttribute('aria-activedescendant'); }
}

Mail.Writer = class {
  /** `d` is a draft as it is stored. */
  constructor(app, id, d) {
    Object.assign(this, { app, id, d: { to: [], cc: [], bcc: [], subject: '', html: '', ...d, files: [...d.files || []] }, urls: new Map() });
    const all = app.box.accounts;
    this.to = new People(this, 'To', this.d.to); this.cc = new People(this, 'Cc', this.d.cc); this.bcc = new People(this, 'Bcc', this.d.bcc);
    this.cc.el.hidden = !this.d.cc.length; this.bcc.el.hidden = !this.d.bcc.length;
    this.to.el.append(h('span', { class: 'almail-more' }, [['Cc', this.cc], ['Bcc', this.bcc]].map(([n, p]) => { const b = button(n, () => { p.el.hidden = false; b.hidden = true; p.input.focus(); }, ''); b.hidden = !p.el.hidden; return b; })));
    this.from = all.length > 1 ? h('select', { 'aria-label': 'From', onchange: () => this.changed() }, all.map((x) => h('option', { value: x.id, selected: x.id === this.d.acct }, x.name ? `${x.name} <${x.mail}>` : x.mail))) : null;
    this.subject = h('input', { type: 'text', 'aria-label': 'Subject', placeholder: 'Subject', oninput: () => this.changed(), maxlength: 900 });
    this.subject.value = this.d.subject;
    this.text = h('div', { class: 'almail-text', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Your text', oninput: () => this.changed() });
    this.list = h('div', { class: 'almail-files' }); this.old = h('div', { class: 'almail-old' }); this.state = h('span', { class: 'almail-state', role: 'status' });
    this.pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { this.attach([...this.pick.files]); this.pick.value = ''; } });
    // The text keeps the cursor while a button is pressed.
    const finger = Mail.ui.touch(), stay = { onpointerdown: (e) => e.preventDefault() }, cmd = (n, name, c, k, v) => round(n, name, () => this.command(c, v), k, stay);
    this.tools = h('div', { class: 'almail-tools', role: 'toolbar', 'aria-label': 'Text' }, cmd('bold', 'Bold', 'bold', 'Ctrl+B'), cmd('italic', 'Italic', 'italic', 'Ctrl+I'), cmd('underline', 'Underlined', 'underline', 'Ctrl+U'), cmd('bullet', 'List', 'insertUnorderedList', 'Ctrl+Shift+8'), cmd('number', 'Numbered list', 'insertOrderedList', 'Ctrl+Shift+7'), cmd('quote', 'Quote', 'formatBlock', 'Ctrl+Shift+9', 'blockquote'), round('link', 'Link', (e) => this.link(e.currentTarget), 'Ctrl+K', stay), cmd('plain', 'Without formatting', 'removeFormat', 'Ctrl+\\'));
    this.title = h('span', { class: 'almail-title' }, this.name());
    this.el = h('section', { class: 'almail-writer', role: 'dialog', 'aria-label': 'Write a mail' },
      // On a phone the keyboard covers the lower half, so what is needed is at the top.
      finger ? h('header', {}, round('back', 'Close and keep as a draft', () => this.close()), h('span', { class: 'almail-titles' }, this.title, this.state), round('clip', 'Add files', (e) => this.files(e.currentTarget), '', stay), round('more', 'More', (e) => { const near = e.currentTarget; app.layer.menu(near, [['Send later', () => this.later(near)], ['Throw this draft away', () => this.discard()]], { focus: false }); }, '', stay), button('Send', () => this.send(), 'solid'))
        : h('header', { ondblclick: () => this.small() }, this.title, round('min', 'Make it small', () => this.small()), round('close', 'Close and keep as a draft', () => this.close(), 'Esc')),
      h('div', { class: 'almail-fields' }, this.from ? h('div', { class: 'almail-row' }, h('span', { class: 'almail-rowname' }, 'From'), this.from) : null, this.to.el, this.cc.el, this.bcc.el, h('div', { class: 'almail-row' }, this.subject), this.text, this.old, this.list),
      finger ? h('footer', {}, this.tools) : h('footer', {}, h('div', { class: 'almail-send' }, button('Send', () => this.send(), 'solid', { title: key('Ctrl+Enter') }), round('clock', 'Send later', (e) => this.later(e.currentTarget))), this.tools, round('clip', 'Add files', (e) => this.files(e.currentTarget)), this.state, round('trash', 'Throw this draft away', () => this.discard())), this.pick);
    this.text.append(R.into(this.d.html, (c) => this.picture(c)));
    if (!this.text.childNodes.length) this.text.append(h('div', {}, h('br')));
    this.el.addEventListener('keydown', (e) => this.keys(e));
    this.text.addEventListener('paste', (e) => this.paste(e));
    this.el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); this.el.classList.add('over'); } });
    this.el.addEventListener('dragleave', (e) => { if (!this.el.contains(e.relatedTarget)) this.el.classList.remove('over'); });
    this.el.addEventListener('drop', (e) => { this.el.classList.remove('over'); if (e.dataTransfer.files.length) { e.preventDefault(); this.attach([...e.dataTransfer.files]); } else if (e.target.closest('.almail-text')) e.preventDefault(); });
    this.drawFiles(); this.drawOld(); this.pictures();
    this.first = this.key();
  }
  name() { return { reply: 'Reply', all: 'Reply to all', forward: 'Forward' }[this.d.how] || 'New mail'; }
  focus() {
    document.execCommand('styleWithCSS', false, false); document.execCommand('defaultParagraphSeparator', false, 'div');
    if (!this.to.list.length) return this.to.input.focus();
    if (!this.subject.value) return this.subject.focus();
    this.text.focus();
    const s = getSelection(); s.selectAllChildren(this.text); s.collapseToStart();
  }
  small() { const on = this.el.classList.toggle('small'); this.title.textContent = on ? this.subject.value || this.name() : this.name(); if (!on) this.text.focus(); }

  // ---- text ------------------------------------------------------------------------------------------------------------------------------

  command(c, v) {
    this.text.focus();
    if (c === 'formatBlock' && getSelection().anchorNode?.parentElement?.closest('blockquote')) document.execCommand('outdent'); else document.execCommand(c, false, v);
    if (c === 'removeFormat') document.execCommand('unlink');
    this.changed();
  }
  keys(e) {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    if (!mod || e.altKey) return;
    const run = { enter: () => this.send(), k: () => this.link(this.text), s: () => this.save(), '\\': () => this.command('removeFormat') }[k] ?? (e.shiftKey ? { Digit7: () => this.command('insertOrderedList'), Digit8: () => this.command('insertUnorderedList'), Digit9: () => this.command('formatBlock', 'blockquote') }[e.code] : null);
    if (run) { e.preventDefault(); run(); }
  }
  link(near) {
    const s = getSelection(), r = s.rangeCount && this.text.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null, a = r && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('a');
    const input = h('input', { type: 'text', placeholder: 'https://', 'aria-label': 'Where the link goes', spellcheck: 'false' });
    input.value = a?.getAttribute('href') || '';
    const done = () => {
      let u = input.value.trim();
      if (u && !/^[a-z]+:/i.test(u)) u = Mail.address(u) ? `mailto:${u}` : `https://${u}`;
      this.app.layer.shut(false); this.text.focus();
      if (r) { s.removeAllRanges(); s.addRange(r); }
      if (a && s.isCollapsed) s.selectAllChildren(a);
      if (!u) document.execCommand('unlink');
      else if (!R.good(u)) this.app.layer.toast('A link has to begin with https:// or be an address');
      else if (s.isCollapsed) document.execCommand('insertHTML', false, `<a href="${R.esc(u)}">${R.esc(u.replace(/^(https?:\/\/|mailto:)/, ''))}</a>`);
      else document.execCommand('createLink', false, u);
      this.changed();
    };
    this.app.layer.popup(near, h('div', { class: 'almail-link', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } } }, input, button('Done', done)));
  }
  paste(e) {
    e.preventDefault();
    const files = [...e.clipboardData.files], html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain'), d = h('div', {});
    if (files.length && !text) return void this.attach(files, true);
    if (html) d.append(R.into(html));
    document.execCommand('insertHTML', false, d.textContent.trim() ? R.html(d) : /\n/.test(text) ? R.plain(text) : R.esc(text));
  }

  // ---- files ------------------------------------------------------------------------------------------------------------------------------------

  files(near) {
    const { shelf, layer } = this.app;
    if (!shelf.files) return this.pick.click();
    const drive = () => { const all = shelf.files(); layer.pick(near, 'Search your files', (q) => all.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).map((f) => [f.name, () => this.put({ name: f.name, size: f.size, kind: Mail.kindOf({ name: f.name, kind: 'application/octet-stream' }), drive: f.id }), { note: `${f.where}, ${size(f.size)}` }])); };
    layer.menu(near, [[`From ${Mail.ui.here()}`, () => this.pick.click()], ['From Drive', drive]], { above: !Mail.ui.touch() });
  }
  get weight() { return this.d.files.reduce((n, f) => n + f.size, 0); }
  heavy() { if (this.weight > LARGEST) this.app.layer.toast(`These files are ${size(this.weight)} together. Most providers take about 18 MB in one mail.`); }
  put(f) { this.d.files.push(f); this.drawFiles(); this.changed(); this.heavy(); }
  async attach(list, inside = false) {
    const { box, layer } = this.app, F = Mail.files;
    for (const file of list) {
      if (file.size > 60e6) { layer.toast(`${file.name} is too large for a mail`); continue; }
      const f = { name: file.name || 'Picture.png', kind: file.type || 'application/octet-stream', size: file.size, busy: true };
      this.d.files.push(f); this.drawFiles();
      try {
        // It is stored at once, as the draft may be finished on another computer.
        const bytes = new Uint8Array(await file.arrayBuffer());
        f.part = await box.store.write(`Draft ${this.id} ${Mail.ui.token(4)}.almail`, F.write(F.make('part', new Map(), [bytes], { name: f.name })));
        if (inside && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
          f.cid = `${Mail.ui.token(8)}@mail`;
          const u = URL.createObjectURL(new Blob([bytes], { type: file.type }));
          this.urls.set(f.cid, u); this.text.focus();
          document.execCommand('insertHTML', false, `<img src="${u}" data-cid="${f.cid}" alt="">`);
        }
        delete f.busy;
      } catch (e) { this.d.files = this.d.files.filter((x) => x !== f); layer.toast(`${f.name} couldn’t be added. ${e.message}`); }
      this.drawFiles(); this.changed();
    }
    this.heavy();
  }
  drawFiles() {
    this.list.replaceChildren(...this.d.files.filter((f) => !f.cid).map((f) => h('div', { class: 'almail-filebox' }, h('span', { class: 'almail-file' }, h('span', { class: 'almail-thumb' }, pic('file')), h('span', { class: 'almail-filename' }, f.name), h('small', {}, f.busy ? 'Adding' : f.drive ? `${size(f.size)}, from Drive` : size(f.size))), round('close', `Take ${f.name} out`, () => { this.d.files = this.d.files.filter((x) => x !== f); this.drop(f); this.drawFiles(); this.changed(); }))));
    this.list.hidden = !this.list.children.length;
  }
  drop(f) { if (f.part) this.app.box.store.remove(f.part).catch(() => {}); }
  picture(cid) { return this.urls.get(cid) ?? (this.d.files.some((f) => f.cid === cid) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=' : null); }
  /** Pictures in the text of a draft that was closed in between. */
  async pictures() {
    for (const f of this.d.files) if (f.cid && f.part && !this.urls.has(f.cid)) try {
      const u = URL.createObjectURL(new Blob([(await Mail.files.readLater(await this.app.box.store.read(f.part))).more[0]], { type: f.kind }));
      this.urls.set(f.cid, u);
      for (const i of this.text.querySelectorAll('img[data-cid]')) if (i.dataset.cid === f.cid) i.src = u;
    } catch {}
  }

  /** The mail that is answered goes along below, and it can be left out. */
  drawOld() {
    const { old } = this.d;
    if (!old) return void this.old.replaceChildren();
    let frame = null;
    const show = h('button', { type: 'button', class: 'almail-dots', 'aria-expanded': 'false', 'aria-label': 'Show the mail that goes along', title: 'Show the mail that goes along', onclick: () => { if (frame) { frame.gone(); frame.remove(); frame = null; } else this.old.append(frame = Mail.frame({ html: old.html, sheet: '', colored: false, pictures: [] }, { title: 'The mail that goes along' })); show.setAttribute('aria-expanded', String(!!frame)); } }, '•••');
    this.old.replaceChildren(h('div', { class: 'almail-oldbar' }, show, h('span', {}, this.d.how === 'forward' ? 'The mail goes along' : old.line),
      button('Leave it out', () => { this.d.old = null; this.drawOld(); this.changed(); this.app.layer.toast('Left out', 'Undo', () => { this.d.old = old; this.drawOld(); this.changed(); }); }),
      button('Put it into the text', () => { this.d.old = null; this.drawOld(); this.text.focus(); getSelection().selectAllChildren(this.text); getSelection().collapseToEnd(); document.execCommand('insertHTML', false, `<div><br></div><div>${R.esc(old.line)}</div><blockquote>${R.plain(old.text)}</blockquote>`); this.changed(); })));
  }

  // ---- keeping and sending --------------------------------------------------------------------------------------------------------------------------

  read() {
    for (const k of ['to', 'cc', 'bcc']) this.d[k] = this[k].list;
    this.d.subject = this.subject.value; this.d.html = R.html(this.text).replace(/^(<div>(<br>)?<\/div>)+$/, ''); if (this.from) this.d.acct = this.from.value;
    return this.d;
  }
  key() { const { t, files, ...d } = this.read(); return JSON.stringify([d, files.filter((f) => !f.busy)]); }
  get unsaved() { return !this.over && !!this.touched && this.key() !== this.first; }
  changed() { this.touched = true; this.state.textContent = ''; clearTimeout(this.timer); this.timer = setTimeout(() => this.save(), 700); }
  get empty() { const d = this.read(); return !d.html.replace(/<(?!img)[^>]*>|&nbsp;|\s/g, '') && !d.files.length && !d.subject.trim() && !d.to.length && !d.cc.length && !d.bcc.length; }
  /** Into the memory at once, and into the file a moment later. */
  save() {
    clearTimeout(this.timer);
    if (!this.unsaved) return;
    this.first = this.key();
    const { t, id, ...d } = this.d;
    this.app.box.keep('drafts', `d:${this.id}`, { ...d, files: d.files.filter((f) => !f.busy) });
    this.state.textContent = 'Kept as a draft';
  }
  end() { this.over = true; clearTimeout(this.timer); for (const u of this.urls.values()) URL.revokeObjectURL(u); for (const f of this.el.querySelectorAll('iframe')) f.gone?.(); this.app.closed(this); }
  close() {
    for (const k of ['to', 'cc', 'bcc']) this[k].take();
    if (this.empty && !this.d.of) this.app.box.keep('drafts', `d:${this.id}`, null);
    else if (this.touched) { this.save(); this.app.layer.toast('Kept in Drafts'); }
    this.end();
  }
  discard() {
    const { app, id } = this, d = { ...this.read() };
    app.box.keep('drafts', `d:${id}`, null);
    this.end();
    if (!this.touched && !d.files.length) return;
    // The files stay until it is sure that nobody wants the draft back.
    const t = setTimeout(() => d.files.forEach((f) => this.drop(f)), 9000);
    app.layer.toast('The draft is gone', 'Undo', () => { clearTimeout(t); app.box.keep('drafts', `d:${id}`, d); app.write(id, d); });
  }
  send(when = 0) {
    const { app } = this, ok = ['to', 'cc', 'bcc'].map((k) => this[k].take()).every(Boolean), d = this.read();
    if (!ok) return app.layer.toast('One of the addresses isn’t right');
    if (!d.to.length && !d.cc.length && !d.bcc.length) { app.layer.toast('Who should get it?'); return this.to.input.focus(); }
    if (d.files.some((f) => f.busy)) return app.layer.toast('A file is still being added');
    const go = () => {
      const { old, html, ...rest } = d, on = d.how === 'forward', body = R.text(this.text);
      const whole = html + (!old ? '' : on ? `<div><br></div><div>${R.esc(old.head).replace(/\n/g, '<br>')}</div><div><br></div>${old.html}` : `<div><br></div><div>${R.esc(old.line)}</div><blockquote>${old.html}</blockquote>`);
      const words = body + (!old ? '' : on ? `\n\n${old.head}\n\n${old.text}` : `\n\n${old.line}\n${old.text.split('\n').map((l) => `>${l && l[0] !== '>' ? ' ' : ''}${l}`).join('\n')}`);
      app.post({ ...rest, draft: { ...d }, html: whole, text: words }, null, when, this.id);
      app.box.keep('drafts', `d:${this.id}`, null);
      this.end();
    };
    const missing = !d.files.length && /\b(attached|attachment)\b/i.test(this.text.textContent);
    if (d.subject.trim() && !missing) return go();
    const b = app.layer.dialog(missing ? 'Send it without a file?' : 'Send it without a subject?', h('p', {}, missing ? 'You wrote about something that is attached, but there is no file.' : 'The subject is empty.'), [button('Go back', () => b.close()), button('Send', () => { b.close(); go(); }, 'solid')]);
  }
  later(near) {
    const { layer } = this.app, at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.getTime(); }, monday = ((8 - new Date().getDay()) % 7) || 7;
    const day = (t) => `${new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}, ${Mail.ui.time(t)}`, must = `Mail has to be open on ${Mail.ui.here()} then. Otherwise it goes as soon as you open it again.`;
    const own = () => {
      const t = new Date(at(1, 9)), z = (n) => String(n).padStart(2, '0'), input = h('input', { type: 'datetime-local', class: 'almail-when', 'aria-label': 'When' });
      input.value = `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T09:00`;
      const box = layer.dialog('When should it go?', [input, h('p', {}, must)], [button('Cancel', () => box.close()), button('Send then', () => { const n = new Date(input.value).getTime(); if (n > Date.now()) { box.close(); this.send(n); } }, 'solid')]);
    };
    const times = [...(new Date().getHours() < 16 ? [['This evening', at(0, 18)]] : []), ['Tomorrow morning', at(1, 8)], ['Monday morning', at(monday, 8)]];
    layer.menu(near, [...times.map(([n, t]) => [n, () => this.send(t), { note: day(t) }]), ['Another time', own], null, [must, () => {}, { off: true }]], { above: !Mail.ui.touch() });
  }
};
})();
