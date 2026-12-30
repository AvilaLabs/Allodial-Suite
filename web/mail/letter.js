// One mail as somebody sees it. The HTML in it was cleaned in the worker, and is shown in a frame of its own that can't run or load
// anything. What it wanted to load is said, and never done.
'use strict';

(() => {
const { pic, button, short, long, size, many, nameOf } = Mail.ui;
const RULES = "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'";
const PICTURE = /^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|svg\+xml)$/i;
const ends = (n) => /\.([a-z0-9]{1,8})$/i.exec(n || '')?.[1].toLowerCase() ?? '';
const KINDS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/plain', log: 'text/plain', json: 'text/plain', xml: 'text/plain', ics: 'text/calendar' };
/** What a file is. Its name counts, since that is what a computer would go by. */
Mail.kindOf = (f) => KINDS[ends(f.name)] || (ends(f.name) ? 'application/octet-stream' : f.kind);
const dark = () => { const c = document.documentElement.style.colorScheme; return c ? c === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

/** Everything that is in a mail, read once and kept for a while. */
Mail.contents = (app, m) => {
  const held = (app.read ??= new Map());
  let c = held.get(m.id);
  held.delete(m.id);
  if (!c) {
    c = (async () => {
      const { raw, parts } = await app.box.letter(m), [shown, look] = await Promise.all([app.workers.read('show', { raw }), app.workers.read('look', { raw })]), files = parts || look.files;
      const fetch = (f) => {
        if (!parts) return app.workers.read('part', { raw, path: f.path });
        const a = app.sync?.accounts.get(m.acct);
        return a ? a.part(m, f.path, f.encoding || '8bit') : Promise.reject(Mail.trouble('This file is still at your provider, and this window has no connection to it.'));
      };
      const bytes = (f) => (f.bytes ??= fetch(f).catch((e) => { f.bytes = null; throw e; })), used = new Set(shown.flatMap((s) => s.pictures));
      return { raw, whole: !parts, shown, look, bytes, files, attached: files.filter((f) => !(f.id && used.has(f.id)) && f.kind !== 'application/pgp-signature' && !(f.kind === 'text/calendar' && !f.name)), of: (id) => files.find((f) => f.id === id) };
    })();
    c.catch(() => held.delete(m.id));
  }
  held.set(m.id, c);
  if (held.size > 24) held.delete(held.keys().next().value);
  return c;
};

/** A frame with cleaned HTML in it, as high as what it shows. On a phone a wide mail is made smaller until it fits, and `finger` hears of its page. */
Mail.frame = (part, { picture, onmail, finger, title = 'The text of the mail' } = {}) => {
  const f = h('iframe', { class: 'almail-frame', sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox', title, referrerpolicy: 'no-referrer' }), card = part.colored, night = dark() && !card;
  const base = `html{color-scheme:${night ? 'dark' : 'light'};overflow:auto hidden}html,body{height:auto!important;min-height:0!important}body{display:flow-root;margin:0;padding:${card ? '14px' : '0 1px 1px'};font:14px/1.55 system-ui,sans-serif;color:${night ? '#ececec' : '#0d0d0d'};overflow-wrap:anywhere;${card ? 'background:#fff' : ''}}`
    + `a{color:${night ? '#9fb0fa' : '#3a4fb0'}}img{max-width:100%;height:auto}img:not([src]){display:none}pre{white-space:pre-wrap}table{max-width:100%}blockquote{margin:0 0 0 2px;padding-left:12px;border-left:2px solid ${night ? '#444' : '#ddd'}}.plain{white-space:pre-wrap}`
    + `details.q{margin:8px 0}details.q>summary{display:inline-block;list-style:none;cursor:pointer;padding:0 8px;border-radius:9px;line-height:16px;font-size:11px;letter-spacing:1px;background:${night ? '#262626' : '#ececec'};color:${night ? '#b4b4b4' : '#5d5d5d'}}details.q>summary::-webkit-details-marker{display:none}@media (pointer:coarse){body{font-size:16px}details.q>summary{padding:8px 16px;border-radius:99px}}`;
  f.classList.toggle('card', card);
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><style>${base}</style><style>${part.sheet}</style></head><body>${part.html}</body></html>`;
  const urls = [];
  let watch = null, turned = null;
  const fit = () => {
    const d = f.contentDocument;
    if (!d?.body) return;
    const now = Math.ceil(Math.max(d.body.getBoundingClientRect().height, 1)) + (d.documentElement.scrollWidth > f.clientWidth + 1 ? 16 : 0);
    if (Math.abs(now - (f.high || 0)) > 1) { f.high = now; f.style.height = `${now}px`; }
    if (f.k < 1) f.style.marginBottom = `${Math.round(now * (f.k - 1))}px`;
  };
  const narrow = () => {
    const d = f.contentDocument, whole = f.parentElement?.clientWidth;
    if (!d?.body || !whole || !Mail.ui.touch()) return;
    Object.assign(f.style, { width: '', transform: '', marginBottom: '' }); f.k = 1;
    const room = f.clientWidth, w = d.documentElement.scrollWidth;
    if (w > room + 1) { f.k = Math.max(0.45, room / w); Object.assign(f.style, { width: `${Math.round(room / f.k)}px`, transform: `scale(${f.k})` }); }
    fit();
  };
  f.addEventListener('load', () => {
    const d = f.contentDocument;
    if (!d?.body) return;
    narrow(); fit();
    watch = new ResizeObserver(fit); watch.observe(d.body);
    if (Mail.ui.touch() && f.parentElement) { let was = f.parentElement.clientWidth; turned = new ResizeObserver(([e]) => { const now = e.target.clientWidth; if (now && now !== was) { was = now; narrow(); } }); turned.observe(f.parentElement); }
    finger?.(d, () => f.contentDocument.documentElement.scrollWidth > f.clientWidth + 1);
    // The scripts of the page may look in, and those of the mail can't run.
    d.addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey) f.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, shiftKey: e.shiftKey, bubbles: true, cancelable: true })); });
    d.addEventListener('click', (e) => { const a = e.target.closest?.('a[href^="mailto:" i]'); if (a && onmail) { e.preventDefault(); onmail(a.getAttribute('href')); } setTimeout(fit); });
    d.addEventListener('toggle', fit, true);
    for (const i of d.querySelectorAll('img[data-picture]')) picture?.(part.pictures[+i.dataset.picture]).then((b) => { if (!b || !f.isConnected) return; const u = URL.createObjectURL(b); urls.push(u); i.addEventListener('load', () => { narrow(); fit(); }); i.src = u; }, () => {});
  });
  f.gone = () => { watch?.disconnect(); turned?.disconnect(); for (const u of urls) URL.revokeObjectURL(u); };
  return f;
};

/** The app for phones can only print its own page, so there the mails go into a part of it that is only seen on paper. The worker has cleaned
 *  them, and here, outside of a frame, whatever could load or run is taken out once more. */
const paper = async (app, mails) => {
  document.querySelector('.almail-sheet')?.gone();
  const people = (l) => (l || []).map(([a, n]) => (n ? `${n} <${a}>` : a)).join(', '), urls = [], title = document.title, line = (n, v) => (v ? h('div', {}, h('b', {}, n), ` ${v}`) : null);
  const sheet = h('div', { class: 'almail-sheet' }, h('style', {}, '@page{margin:16mm}'));
  for (const m of mails) {
    const c = await Mail.contents(app, m), { about } = m, one = h('article', {}, h('h1', {}, about.s || 'No subject'), line('From', people(about.f)), line('To', people(about.t)), line('Cc', people(about.c)), line('Date', long(about.d)), line('Files', c.attached.map((f) => f.name || 'File').join(', ')), h('hr'));
    for (const s of c.shown) {
      const part = h('section', {}), body = new DOMParser().parseFromString(s.html, 'text/html').body;
      for (const e of body.querySelectorAll('script,style,iframe,frame,object,embed,link,meta,base,form,template,video,audio')) e.remove();
      for (const e of body.querySelectorAll('*')) for (const { name } of [...e.attributes]) if (/^on|^(src|srcset|srcdoc|poster|background|action|formaction|ping|href|xlink:href)$/i.test(name)) e.removeAttribute(name);
      part.attachShadow({ mode: 'open' }).append(h('style', {}, ':host{display:block}img{max-width:100%;height:auto}img:not([src]){display:none}pre,.plain{white-space:pre-wrap}'), h('style', {}, s.sheet), ...body.childNodes);
      await Promise.all([...part.shadowRoot.querySelectorAll('img[data-picture]')].map(async (i) => { try { const f = c.of(s.pictures[+i.dataset.picture]); if (!f || !PICTURE.test(f.kind)) return; const u = URL.createObjectURL(new Blob([await c.bytes(f)], { type: f.kind })); urls.push(u); i.src = u; await i.decode(); } catch { /* it prints without it */ } }));
      one.append(part);
    }
    sheet.append(one);
  }
  sheet.gone = () => { removeEventListener('afterprint', sheet.gone); sheet.remove(); document.title = title; for (const u of urls) URL.revokeObjectURL(u); };
  document.body.append(sheet); document.title = mails[0].about.s || 'Mail';
  addEventListener('afterprint', sheet.gone);
  globalThis.print();
};

/** Each part of a mail keeps its own rules for how it looks, so one can't change another one on the same paper. */
Mail.print = async (app, mails) => {
  if (document.documentElement.classList.contains('phone')) return paper(app, mails);
  const text = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), people = (l) => text((l || []).map(([a, n]) => (n ? `${n} <${a}>` : a)).join(', ')), pictures = [], urls = [];
  let all = '';
  for (const m of mails) {
    const c = await Mail.contents(app, m), { about } = m, line = (n, v) => (v ? `<div><b>${n}</b> ${v}</div>` : '');
    all += `<article><h1>${text(about.s) || 'No subject'}</h1>${line('From', people(about.f))}${line('To', people(about.t))}${line('Cc', people(about.c))}${line('Date', text(long(about.d)))}${line('Files', text(c.attached.map((f) => f.name || 'File').join(', ')))}<hr>`;
    for (const s of c.shown) {
      all += `<section><template shadowrootmode="open"><style>:host{display:block}img{max-width:100%;height:auto}img:not([src]){display:none}pre,.plain{white-space:pre-wrap}</style><style>${s.sheet}</style>${s.html}</template></section>`;
      pictures.push(s.pictures.map((id) => { const f = c.of(id); return f && PICTURE.test(f.kind) ? () => c.bytes(f).then((b) => new Blob([b], { type: f.kind })) : null; }));
    }
    all += '</article>';
  }
  document.querySelector('.almail-paper')?.gone();
  const f = h('iframe', { class: 'almail-paper', sandbox: 'allow-same-origin allow-modals', 'aria-hidden': 'true', tabindex: -1 }), title = document.title;
  f.gone = () => { f.remove(); for (const u of urls) URL.revokeObjectURL(u); };
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><title>${text(mails[0].about.s)}</title><style>html{color-scheme:light}body{margin:0;font:11pt/1.45 system-ui,sans-serif;color:#000;background:#fff;overflow-wrap:anywhere}h1{font-size:15pt;margin:0 0 8pt}b{font-weight:600}hr{border:0;border-top:1px solid #bbb;margin:8pt 0 12pt}article+article{break-before:page}@page{margin:16mm}</style></head><body>${all}</body></html>`;
  await new Promise((ok) => { f.addEventListener('load', ok, { once: true }); document.body.append(f); });
  const parts = [...f.contentDocument.querySelectorAll('section')];
  await Promise.all(parts.flatMap((p, n) => [...p.shadowRoot?.querySelectorAll('img[data-picture]') ?? []].map(async (i) => { try { const b = await pictures[n][+i.dataset.picture]?.(); if (!b) return; const u = URL.createObjectURL(b); urls.push(u); i.src = u; await i.decode(); } catch { /* it prints without it */ } })));
  if (parts.some((p) => !p.shadowRoot)) { f.gone(); throw Mail.trouble('This browser is too old to print mails.'); }
  f.contentWindow.addEventListener('afterprint', () => setTimeout(f.gone, 500), { once: true });
  f.contentWindow.print();
};

Mail.Letter = class {
  constructor(app, m, open) {
    Object.assign(this, { app, m });
    this.el = h('article', { class: 'almail-mail', 'aria-label': `From ${nameOf(m.about.f[0])}` });
    this.toggle(open);
  }
  gone() { for (const f of this.el.querySelectorAll('iframe')) f.gone?.(); }
  toggle(open = !this.open) {
    if (this.open === open) return;
    this.open = open;
    this.gone();
    const { app, m } = this, { about } = m;
    this.el.classList.toggle('open', open);
    if (!open) {
      this.el.replaceChildren(h('button', { type: 'button', class: 'almail-line', 'aria-expanded': 'false', onclick: () => this.toggle(true) }, h('strong', {}, app.nameFor(about.f[0])), h('span', { class: 'almail-snip' }, about.p), h('time', {}, short(about.d))));
      return;
    }
    const names = [...about.t || [], ...about.c || []].map((p) => (app.mine(p[0]) ? 'you' : nameOf(p)));
    const who = h('button', { type: 'button', class: 'almail-to', 'aria-expanded': 'false', title: 'Show all addresses', onclick: () => { all.hidden = !all.hidden; who.setAttribute('aria-expanded', String(!all.hidden)); } }, names.length ? `to ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}` : 'It doesn’t say to whom');
    const row = (n, l) => (l?.length ? h('div', {}, h('dt', {}, n), h('dd', {}, l.map(([a, name]) => h('span', {}, name ? `${name} <${a}>` : a)))) : null);
    const all = h('dl', { class: 'almail-people', hidden: true }, row('From', about.f), row('To', about.t), row('Cc', about.c), row('Bcc', about.b), row('Answers to', about.y), h('div', {}, h('dt', {}, 'Date'), h('dd', {}, long(about.d))));
    this.body = h('div', { class: 'almail-body' }, h('p', { class: 'almail-wait' }));
    this.starred = Mail.ui.round('star', 'Star', () => app.act([m], { star: +!m.star }));
    const signs = Mail.signs(about, { known: (n) => app.known(n), mine: app.box.accounts.map((a) => a.mail), myName: app.box.accounts.find((a) => a.id === m.acct)?.name });
    this.el.replaceChildren(
      h('header', {},
        h('div', { class: 'almail-from' }, h('button', { type: 'button', class: 'almail-who', 'aria-expanded': 'true', onclick: () => { if (app.letters?.length > 1) this.toggle(false); } }, h('strong', {}, nameOf(about.f[0])), about.f[0]?.[1] ? h('span', {}, about.f[0][0]) : null), who),
        h('time', { title: long(about.d) }, short(about.d)),
        h('div', { class: 'almail-acts' }, this.starred, Mail.ui.round('reply', 'Reply', () => app.answer(m, 'reply')), Mail.ui.round('more', 'More for this mail', (e) => this.more(e.currentTarget)))),
      all, signs.length ? h('div', { class: 'almail-signs', role: 'note' }, signs.map((s) => h('p', {}, pic('warn'), s.say))) : '', this.body);
    this.marks();
    this.fill();
  }
  marks() { if (!this.open) return; const n = Mail.ui.round(this.m.star ? 'starred' : 'star', this.m.star ? 'Take the star away' : 'Star', () => this.app.act([this.m], { star: +!this.m.star })); this.starred.replaceWith(n); this.starred = n; }
  more(near) {
    const { app, m } = this;
    app.layer.menu(near, [['Reply', () => app.answer(m, 'reply')], ['Reply to all', () => app.answer(m, 'all')], ['Forward', () => app.answer(m, 'forward')], null,
      ['Unread from here', () => app.unreadFrom(m)], ['Move this mail to the bin', () => app.act([m], { to: 'trash' }, 'Moved to the bin')], null, ['Show how it came', () => this.source()], ['Save it as a file', () => this.saveRaw()], ['Print', () => app.print([m])]]);
  }
  async source() {
    const { app, m } = this;
    try { const { raw } = await Mail.contents(app, m), box = app.layer.dialog('How it came', h('pre', { class: 'almail-source', tabindex: 0 }, new TextDecoder().decode(raw.subarray(0, 300e3))), [button('Close', () => box.close())], { wide: true }); } catch (e) { app.layer.toast(e.message); }
  }
  async saveRaw() {
    const { app, m } = this;
    try {
      const c = await Mail.contents(app, m);
      if (!c.whole) app.layer.toast('The files in this mail are still at your provider, so they aren’t in the saved one');
      app.give(new Blob([c.raw], { type: 'message/rfc822' }), `${m.about.s.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 80) || 'Mail'}.eml`);
    } catch (e) { app.layer.toast(e.message); }
  }
  async fill() {
    const { app, m, body } = this, slow = setTimeout(() => { if (body.firstChild?.className === 'almail-wait') body.firstChild.textContent = 'Opening'; }, 250);
    let c;
    try { c = await Mail.contents(app, m); } catch (e) { clearTimeout(slow); body.replaceChildren(h('p', { class: 'almail-none' }, `${e.message} `, button('Try again', () => this.fill(), 'quiet edge'))); return; }
    clearTimeout(slow);
    if (body !== this.body || !this.open) return;
    const out = [], remote = c.shown.reduce((n, s) => n + s.remote, 0), lies = c.shown.reduce((n, s) => n + s.lies, 0);
    if (lies) out.push(h('p', { class: 'almail-note warn' }, pic('warn'), lies === 1 ? 'A link in this mail says one address and leads to another. The real one is written behind it.' : `${lies} links in this mail say one address and lead to another. The real ones are written behind them.`));
    if (remote) out.push(h('p', { class: 'almail-note' }, `This mail wanted to load ${remote === 1 ? 'something' : many(remote, 'thing')} from the internet. Mail didn’t, so the sender can’t see that you opened it.`));
    const dates = c.files.filter((f) => Mail.kindOf(f) === 'text/calendar' || f.kind === 'text/calendar'), cards = h('div', {});
    out.push(cards);
    for (const s of c.shown) if (s.html.trim()) out.push(Mail.frame(s, { picture: async (id) => { const f = c.of(id); return f && PICTURE.test(f.kind) ? new Blob([await c.bytes(f)], { type: f.kind }) : null; }, onmail: (u) => app.mailto(u), finger: (d, wide) => app.sideways(d, wide) }));
    if (c.shown.some((s) => s.cut)) out.push(h('p', { class: 'almail-note' }, 'This mail is very long, and only the beginning is shown.'));
    if (!c.shown.some((s) => s.html.trim()) && !c.attached.length) out.push(h('p', { class: 'almail-none' }, 'There is no text in this mail.'));
    if (c.attached.length) out.push(this.files(c));
    body.replaceChildren(...out);
    if (dates.length && typeof Calendar === 'object') this.invited(c, dates, cards).catch((e) => console.warn(e));
  }

  // ---- files --------------------------------------------------------------------------------------------------------------------------

  files(c) {
    const l = c.attached, all = h('div', { class: 'almail-files' });
    for (const f of l) {
      const kind = Mail.kindOf(f), name = f.name || (kind.startsWith('image/') ? 'Picture' : 'File without a name');
      const b = h('button', { type: 'button', class: 'almail-file', title: name, onclick: () => this.show(c, f, name) }, h('span', { class: 'almail-thumb' }, pic('file')), h('span', { class: 'almail-filename' }, name), h('small', {}, `${ends(name).toUpperCase() || 'File'}, ${size(f.size)}`));
      if (PICTURE.test(kind) && c.whole && f.size < 8e6) c.bytes(f).then((x) => { const i = h('img', { alt: '' }), u = URL.createObjectURL(new Blob([x], { type: kind })); i.onload = () => { b.firstChild.replaceChildren(i); URL.revokeObjectURL(u); }; i.onerror = () => URL.revokeObjectURL(u); i.src = u; }, () => {});
      all.append(h('div', { class: 'almail-filebox' }, b, Mail.ui.round('save', `Save ${name}`, (e) => this.keepMenu(e.currentTarget, c, [[f, name]]))));
    }
    if (l.length > 1) all.append(button('Save all', (e) => this.keepMenu(e.currentTarget, c, l.map((f) => [f, f.name || 'File']))));
    return all;
  }
  keepMenu(near, c, l) {
    const { app } = this;
    const each = async (f) => { try { for (const [x, name] of l) await f(await c.bytes(x), name); return true; } catch (e) { app.layer.toast(e.message); return false; } };
    app.layer.menu(near, [app.shelf.keep ? ['Save to Drive', async () => { if (await each((b, name) => app.shelf.keep(name, b))) app.layer.toast(l.length === 1 ? `${l[0][1]} is in your files` : `${l.length} files are in your files`); }] : undefined, [`Save to ${Mail.ui.here()}`, () => each((b, name) => app.give(new Blob([b]), name))]]);
  }
  async show(c, f, name) {
    const { app } = this, kind = Mail.kindOf(f), save = button('Save', (e) => this.keepMenu(e.currentTarget, c, [[f, name]]), 'quiet edge');
    const pdf = kind === 'application/pdf' && Mail.ui.touch() && navigator.pdfViewerEnabled === false; // most phones show none in a page
    if (pdf || (!PICTURE.test(kind) && kind !== 'application/pdf' && !kind.startsWith('text/'))) {
      const box = app.layer.dialog(name, h('p', {}, pdf ? `To read this PDF, save it to ${app.shelf.keep ? 'Drive and open it there' : Mail.ui.here()}.` : 'Mail can’t show this kind of file. Save it only if you know who sent it and what it is.'), [save, button('Close', () => box.close(), 'solid')]);
      return;
    }
    const holder = h('div', { class: 'almail-look' }, h('p', { class: 'almail-wait' }, 'Opening'));
    let url = null;
    const box = app.layer.dialog(name, holder, [save, button('Close', () => box.close(), 'solid')], { wide: true, shut: () => url && URL.revokeObjectURL(url) });
    try {
      const b = await c.bytes(f);
      if (kind.startsWith('text/')) holder.replaceChildren(h('pre', { class: 'almail-source', tabindex: 0 }, new TextDecoder().decode(b.subarray(0, 1e6))));
      else { url = URL.createObjectURL(new Blob([b], { type: kind })); holder.replaceChildren(kind === 'application/pdf' ? h('iframe', { src: url, title: name }) : h('img', { src: url, alt: name })); }
    } catch (e) { holder.replaceChildren(h('p', { class: 'almail-none' }, e.message)); }
  }

  // ---- invitations ------------------------------------------------------------------------------------------------------------------------

  /** Shows what an invitation is about. Nothing gets into the calendar before somebody presses a button here. */
  async invited(c, files, holder) {
    if (this.app.mine(this.m.about.f[0]?.[0])) return; // what one sent oneself
    const { app, m } = this, seen = new Set(), acct = app.box.accounts.find((a) => a.id === m.acct) || {}, shelf = app.shelf.calendar;
    for (const f of files.slice(0, 5)) {
      const inv = Calendar.invitation(await c.bytes(f));
      if (!inv || seen.has(`${inv.uid} ${inv.kind}`)) continue;
      seen.add(`${inv.uid} ${inv.kind}`);
      const guest = inv.guests.find((g) => app.mine(g.mail)), me = { mail: guest?.mail || acct.mail, name: guest?.name || acct.name || '' }, sender = m.about.f[0]?.[0] || null, asks = ['invitation', 'change'].includes(inv.kind) && inv.by && !app.mine(inv.by.mail);
      const card = h('section', { class: 'almail-date', 'aria-label': 'Invitation' }), KIND = { invitation: 'Invitation', change: 'Changed invitation', cancellation: 'Called off', answer: 'Answer to your invitation', event: 'Event' };
      const draw = async () => {
        let file = null;
        if (shelf) try { file = await shelf.read() || Calendar.blank(); } catch { file = null; }
        const would = (a) => (file ? Calendar.withInvitation(file, inv, a, { sender, me }) : null), had = guest ? app.box.setting(`c:${inv.uid}`, null) : null, plan = would(null), free = file && inv.from && !['cancellation', 'answer'].includes(inv.kind) ? Calendar.free(file, inv.from, inv.to, { except: inv.uid }) : null;
        const say = (a) => async () => {
          for (const b of card.querySelectorAll('button')) b.disabled = true;
          try {
            if (shelf) file = await shelf.read() || Calendar.blank(); // it may have changed since this was drawn, also by another invitation beside it
            const w = would(a);
            if (w?.bytes) await shelf.write(w.bytes);
            if (a) {
              const word = { yes: 'Accepted', maybe: 'Maybe', no: 'Declined' }[a];
              app.box.keep('accounts', `s:c:${inv.uid}`, a);
              app.post({ acct: m.acct, to: [inv.by.name ? [inv.by.mail, inv.by.name] : [inv.by.mail]], subject: `${word}: ${inv.title}`, text: `${me.name || me.mail}: ${word}\n${inv.title}\n${inv.when}`, calendar: ['REPLY', Calendar.answer(inv, me, a)], of: m.id, how: 'date', answers: m.about.i, before: [m.about.i].filter(Boolean) }, `${inv.by.name || inv.by.mail} gets your answer`);
            } else app.layer.toast('Your calendar has it now');
          } catch (e) { app.layer.toast(e.message); }
          draw();
        };
        const buttons = asks ? [['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']].map(([k, n]) => button(n, say(k), had === k ? 'solid' : 'quiet edge', { 'aria-pressed': String(had === k) })) : plan?.bytes ? [button({ cancellation: 'Take it out of the calendar', answer: 'Write it into the calendar' }[inv.kind] || 'Add it to the calendar', say(null), 'quiet edge')] : [];
        if (plan?.before) buttons.push(button('Show in the calendar', () => app.tab('Calendar', inv.uid), 'quiet'));
        const dim = (...t) => h('p', { class: 'dim' }, ...t);
        card.replaceChildren(h('div', { class: 'almail-datehead' }, pic('calendar'), KIND[inv.kind] || 'Event'), h('h3', {}, inv.title || 'Without a title'), h('p', {}, `${inv.when}${inv.repeats ? `. ${inv.repeats}` : ''}`),
          inv.place ? dim(inv.place) : '', inv.by ? dim(`From ${inv.by.name ? `${inv.by.name} (${inv.by.mail})` : inv.by.mail}${inv.guests.length > 1 ? `, ${many(inv.guests.length, 'guest')}` : ''}`) : '',
          inv.who ? h('p', {}, `${inv.who.name || inv.who.mail} says ${inv.who.answer}${inv.who.words ? `. “${inv.who.words}”` : ''}`) : '',
          free && !free.free ? dim(`At that time you have ${free.busy.slice(0, 2).map((b) => `“${b.title}” (${b.when})`).join(' and ')}${free.busy.length > 2 ? ` and ${free.busy.length - 2} more` : ''}.`) : '',
          plan?.say && !asks ? dim(plan.say) : '', plan && plan.sure === false ? h('div', { class: 'almail-signs' }, h('p', {}, pic('warn'), `This came from ${sender || 'somebody who isn’t named'}, and not from who the invitation says.`)) : '', buttons.length ? h('div', { class: 'actions' }, buttons) : '');
      };
      await draw();
      holder.append(card);
    }
  }
};
})();
