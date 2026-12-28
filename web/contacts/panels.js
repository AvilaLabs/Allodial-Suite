// What opens beside the list or above it: the preview of a file, two people side by side, a text that was pasted, a QR code, a
// picture that is cut, and paper.
'use strict';

(() => {
const C = globalThis.Contacts, F = C.format, { mark, button, avatar, dialog, toast, upper, dateSaid, still } = C.ui, { count } = C.given;
const { KINDS, PARTS } = F, { TITLE, ICONS, NAMES, line } = C.person;
const check = (text, on, act) => { const i = h('input', { type: 'checkbox', checked: on }); i.addEventListener('change', () => act(i.checked)); return h('label', { class: 'alc-tickline' }, i, h('span', {}, text)); };

// ---- a table, before it comes in -------------------------------------------------------------------------------------------------

/** Shows what each column is taken for, and lets it be changed. Gives the table as it is to be read, or null. */
function askCsv(bytes, name) {
  let table = C.csv.look(bytes);
  return new Promise((done) => {
    let yes = false;
    const grid = h('div', { class: 'alc-table', tabindex: '0', role: 'region', 'aria-label': 'The first rows' }), sum = h('p', { role: 'status' }), days = h('span', {}), go = button('Bring them in', () => { yes = true; box.close(); }, 'solid');
    const draw = () => {
      const some = table.rows.filter((r) => r.some((c) => c.trim())).slice(0, 4), found = C.csv.people(table);
      const groups = new Map(); for (const [to, words, g] of C.csv.TARGETS) groups.set(g || '', [...(groups.get(g || '') || []), [to, words]]);
      const choose = (c, i) => { const now = c.to + (c.label && !['own', 'skip'].includes(c.to) && C.csv.TARGETS.some((t) => t[0] === `${c.to}:${c.label}`) ? `:${c.label}` : ''), known = C.csv.TARGETS.some((t) => t[0] === now), s = h('select', { class: 'alc-in', 'aria-label': `What column ${i + 1} is` }, !known && h('option', { value: '=' }, `${wordsFor(c)}`), [...groups].flatMap(([g, l]) => (g ? h('optgroup', { label: g }, l.map(([v, w]) => h('option', { value: v }, w))) : l.map(([v, w]) => h('option', { value: v }, w))))); s.value = known ? now : '='; s.addEventListener('change', () => { const to = s.value; if (to === '=') return; table.columns[i] = { to, label: to === 'own' ? table.heads[i] || `Column ${i + 1}` : '', g: to.startsWith('work') ? 'work' : to.startsWith('addr') ? `a${to.split(':')[1] || ''}` : `c${i}` }; if (to.startsWith('date')) table.unsure = true; draw(); grid.querySelectorAll('select')[i]?.focus(); }); return s; };
      const x = grid.scrollLeft;
      grid.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, table.columns.map((c, i) => h('th', { scope: 'col', class: c.to === 'skip' ? 'out' : '' }, h('span', { dir: 'auto' }, table.heads[i] || `Column ${i + 1}`), choose(c, i))))), h('tbody', {}, some.map((r) => h('tr', {}, table.columns.map((c, i) => h('td', { dir: 'auto', class: c.to === 'skip' ? 'out' : '' }, (r[i] || '').slice(0, 80))))))));
      grid.scrollLeft = x;
      sum.textContent = `${count(found.people.length, 'person', 'people')} in ${name || 'this table'}. Look at what each column is, and change what isn’t right.`;
      go.disabled = !found.people.length;
      days.replaceChildren(...(table.unsure ? [h('label', { class: 'alc-tickline' }, h('span', {}, 'Days are written'), (() => { const s = h('select', { class: 'alc-in' }, h('option', { value: 'dmy' }, 'day, month, year'), h('option', { value: 'mdy' }, 'month, day, year')); s.value = table.dates || 'mdy'; s.addEventListener('change', () => { table.dates = s.value; }); return s; })())] : []));
    };
    const box = dialog('What is in this table?', h('div', {}, sum, grid, h('div', { class: 'alc-ticks' }, check('The first row has the headings', table.headed, (on) => { table = C.csv.look(bytes, { headed: on }); draw(); }), days)), [button('Cancel', () => box.close()), go], { wide: true });
    box.addEventListener('close', () => done(yes ? table : null));
    draw();
  });
}
const wordsFor = (c) => { if (c.to === 'label') return 'Label of the next column'; const t = C.csv.TARGETS.find((x) => x[0] === c.to) || C.csv.TARGETS.find((x) => x[0] === c.to.split(':')[0]); return t ? t[1] + (c.label ? `, ${c.label}` : '') : upper(c.label || c.to.replace(/[.:]/g, ' ')); };
const readCsv = async (bytes, name, table) => { const found = C.csv.people(table), book = F.make(), r = C.given.ready(book, found); for (const p of r.people) book.people.set(p.id, p); for (const l of r.labels) book.labels.set(l.id, l); book.came = { from: F.line(String(name || ''), 200), said: r.said.slice(0, 20) }; return F.write(book); };

/** Asks before the people of a file go into the open book. Gives { label } or null. */
function askCards(r, name) {
  return new Promise((done) => {
    let yes = null, label = ''; const some = C.finding.usual().arrange(r.people).slice(0, 60).map((x) => x.p);
    const box = dialog(r.people.length ? `${count(r.people.length, 'person', 'people')} to bring in` : 'Nobody to bring in', h('div', {}, h('p', {}, [`From ${name}.`, ...r.said.slice(1)].join(' ')), some.length > 0 && h('div', { class: 'alc-some' }, some.map((p) => h('span', {}, avatar(p, 'small'), h('span', { dir: 'auto' }, F.nameOf(p) || 'No name'))), r.people.length > some.length && h('span', { class: 'alc-dim' }, `and ${(r.people.length - some.length).toLocaleString('en')} more`)), r.people.length > 1 && check('Give all of them a label, so that you find them again', false, (on) => { label = on ? F.line(name.replace(/\.\w+$/, ''), 100) : ''; })),
      r.people.length ? [button('Cancel', () => box.close()), button('Bring them in', () => { yes = { label }; box.close(); }, 'solid')] : [button('Close', () => box.close(), 'solid')]);
    box.addEventListener('close', () => done(yes));
  });
}
function report(said) { const box = dialog(said[0].replace(/\.$/, ''), said.length > 1 ? h('ul', { class: 'alc-said' }, said.slice(1).map((s) => h('li', { dir: 'auto' }, s))) : h('p', {}, 'Nothing was left out.'), [button('Good', () => box.close(), 'solid')]); }

// ---- a text that was pasted --------------------------------------------------------------------------------------------------------------

/** Shows what was found in a text. `take` gets what somebody left ticked, as what goes into a person. */
function askText(text, person, take) {
  const area = h('textarea', { class: 'alc-in alc-pasted', rows: '6', placeholder: 'Paste the end of an email or an address here', 'aria-label': 'The text', dir: 'auto' }), list = h('div', { class: 'alc-found', role: 'group', 'aria-label': 'What was found' }), go = button('Fill in', () => { fill(); box.close(); }, 'solid');
  area.value = text; let rows = [];
  const KIND = [['name', 'Name'], ['work.title', 'Job title'], ['work.company', 'Company'], ['work.department', 'Department'], ['tel', 'Phone'], ['mail', 'Email'], ['addr', 'Address'], ['web', 'Website'], ['note', 'Note']];
  const look = () => {
    const f = C.signature.read(area.value), p = person; rows = [];
    const put = (what, value, on = true, extra) => { if (value) rows.push({ what, value, on, was: value, ...extra }); };
    put('name', F.composed(f.name), !F.hasName(p), { name: f.name });
    for (const k of ['title', 'company', 'department']) put(`work.${k}`, f.work[k], !p.work[0]?.value[k]);
    for (const k of ['tel', 'mail', 'web']) for (const x of f[k]) put(k, x.value, !p[k].some((y) => JSON.stringify(C.same.valueKey(k, y.value)) === JSON.stringify(C.same.valueKey(k, x.value))), { label: x.label });
    for (const x of f.addr) put('addr', F.addressLines(x.value).join(', '), true, { label: x.label, parts: x.value });
    for (const s of f.rest) put('note', s, false);
    list.replaceChildren(...rows.map((r) => {
      const tick = h('input', { type: 'checkbox', checked: r.on, 'aria-label': `Take over ${r.value}` }), kind = h('select', { class: 'alc-in', 'aria-label': 'What it is' }, KIND.map(([v, w]) => h('option', { value: v }, w))), value = h('input', { class: 'alc-in', 'aria-label': 'What it says', dir: 'auto' }), label = h('small', {}, r.label || '');
      kind.value = r.what; value.value = r.value; const el = h('div', { class: `alc-foundline ${r.on ? '' : 'off'}` }, tick, kind, value, label), turn = (on) => { r.on = tick.checked = on; el.classList.toggle('off', !on); go.disabled = !rows.some((x) => x.on); };
      tick.addEventListener('change', () => turn(tick.checked)); kind.addEventListener('change', () => { r.what = kind.value; r.label = ''; label.textContent = ''; turn(true); }); value.addEventListener('input', () => { r.value = value.value; turn(!!value.value.trim()); });
      return el;
    }));
    if (area.value.trim() && !rows.length) list.append(h('p', { class: 'alc-dim' }, 'Nothing was found in it.'));
    go.disabled = !rows.some((r) => r.on);
  };
  const fill = () => {
    const c = {}, on = rows.filter((r) => r.on && r.value.trim()), p = person, add = (k, label, value) => { c[k] = [...(c[k] || p[k]), F.item(k, label, value)]; };
    const work = {}; const notes = [];
    for (const r of on) {
      if (r.what === 'name') c.name = { ...p.name, ...(r.value === r.was && r.name ? r.name : F.splitName(r.value)) };
      else if (r.what.startsWith('work.')) work[r.what.slice(5)] = r.value;
      else if (r.what === 'addr') { const again = r.value === r.was && r.parts ? r.parts : C.signature.read(r.value).addr[0]?.value; add('addr', r.label || '', again || { street: r.value }); }
      else if (r.what === 'note') notes.push(r.value); else add(r.what, r.label || (r.what === 'tel' && !p.tel.length ? 'mobile' : ''), r.value);
    }
    if (Object.keys(work).length) c.work = p.work.length ? [{ ...p.work[0], value: { ...p.work[0].value, ...work } }, ...p.work.slice(1)] : [F.item('work', '', work)];
    if (notes.length) c.note = [p.note, ...notes].filter(Boolean).join('\n');
    take(c);
  };
  area.addEventListener('input', look);
  const box = dialog(text ? 'Is this right?' : 'Paste an address or signature', h('div', {}, h('p', {}, text ? 'This was found in what you pasted. Take out what you don’t want.' : 'You see what is found in it before anything is filled in.'), area, list), [button('Cancel', () => box.close()), go]);
  area.addEventListener('paste', () => setTimeout(look)); look(); (text ? go : area).focus();
}

// ---- two people side by side -------------------------------------------------------------------------------------------------------------

/** People who may be the same, next to each other and next to what they would be together. */
function compare(app, group) {
  const box = h('div', { class: 'alc-compare' }), ro = app.book.readonly; let people = group.people.map((p) => app.book.get(p.id)).filter((p) => p && !p.gone);
  const on = new Set(people.map((p) => p.id));
  const draw = () => {
    const chosen = people.filter((p) => on.has(p.id)), one = chosen.length > 1 ? C.same.join(chosen) : null, cols = [...people, ...(one ? [one] : [])];
    const said = (p, k) => (k === 'note' ? [p.note].filter(Boolean) : k === 'labels' ? p.labels.map((l) => app.book.doc.labels.get(l)?.name).filter(Boolean) : k === 'nick' ? [p.name.nick].filter(Boolean) : p[k].map((x) => line(k, x) + (x.label ? `\n${x.label}` : '')));
    const rows = ['nick', 'work', 'tel', 'mail', 'chat', 'addr', 'web', 'date', 'rel', 'own', 'labels', 'note'].filter((k) => cols.some((p) => said(p, k).length)), values = (p, k) => (KINDS.includes(k) ? p[k].map((x) => C.same.valueKey(k, x.value)) : said(p, k)), alike = (a, b) => (a?.digits && b?.digits ? C.finding.sameNumber(a, b) : JSON.stringify(a) === JSON.stringify(b));
    const cell = (p, k, i, r) => { const others = people.filter((q) => q !== p).flatMap((q) => values(q, k)), mine = values(p, k); return h('div', { class: `alc-cell ${p === one ? 'one' : ''}`, style: `grid-column:${i + 2};grid-row:${r}`, role: 'cell' }, said(p, k).map((s, n) => { const [v, l] = [s.slice(0, s.lastIndexOf('\n') < 0 || !KINDS.includes(k) ? undefined : s.lastIndexOf('\n')), KINDS.includes(k) && s.includes('\n') ? s.slice(s.lastIndexOf('\n') + 1) : '']; return h('p', { dir: 'auto', class: p !== one && !others.some((o) => alike(o, mine[n])) ? 'only' : '' }, v, l && h('small', {}, l)); })); };
    box.replaceChildren(h('header', { class: 'alc-comparehead' }, h('h1', { tabindex: '-1' }, 'Is this the same person?'), h('p', {}, group.why ? `They have ${group.why}. ` : '', 'Nothing gets lost when you join them, and you can undo it.')),
      h('div', { class: 'alc-side2', role: 'table', 'aria-label': 'Side by side', style: `grid-template-columns: 74px repeat(${cols.length}, minmax(150px, 1fr))` },
        cols.map((p, i) => h('div', { class: `alc-cell head ${p === one ? 'one' : ''}`, style: `grid-column:${i + 2};grid-row:1`, role: 'columnheader' }, h('small', {}, p === one ? 'Together' : ' '), avatar(p, 'mid'), h('b', { dir: 'auto' }, F.nameOf(p) || 'No name'), people.length > 2 && p !== one && check('Join', on.has(p.id), (y) => { if (y) on.add(p.id); else on.delete(p.id); draw(); }))),
        rows.flatMap((k, r) => [h('div', { class: 'alc-cell what', style: `grid-column:1;grid-row:${r + 2}`, role: 'rowheader' }, k === 'nick' ? 'Nickname' : k === 'labels' ? 'Labels' : k === 'note' ? 'Note' : TITLE[k]), ...cols.map((p, i) => cell(p, k, i, r + 2))])),
      !ro && h('div', { class: 'actions end alc-comparedo' }, button('Not the same', () => app.apart(people)), button(chosen.length > 2 ? `Join these ${chosen.length}` : 'Join', () => app.join(chosen, one), 'solid')));
    box.querySelector('.alc-comparedo .solid')?.toggleAttribute('disabled', !one);
  };
  draw();
  return box;
}

// ---- a QR code -----------------------------------------------------------------------------------------------------------------------------

function qr(p) {
  const { text, less } = C.given.forPhone(p), grid = C.qr.make(text, { level: C.qr.holds(6, 'M') > text.length + 2 ? 'M' : 'L' });
  if (!grid) { toast('This is too much for a QR code'); return; }
  const n = grid.length + 8, pic = h('div', { class: 'alc-qr', role: 'img', 'aria-label': `QR code with ${F.nameOf(p)}`, html: `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${C.qr.path(grid)}"/></svg>` }); // only numbers of our own
  const box = dialog(F.nameOf(p) || 'QR code', h('div', { class: 'alc-qrbox' }, pic, h('p', {}, `Point the camera of a phone at it to add ${F.nameOf(p) || 'them'} there. ${less ? 'Only the most important numbers and addresses are in it. ' : ''}Notes and pictures are not in it.`)), [button('Close', () => box.close(), 'solid')]);
}

// ---- cutting a picture -------------------------------------------------------------------------------------------------------------------------

async function crop(file, take) {
  let image; const type = file.type || 'image/jpeg';
  try { if (file.size > 60e6) throw 0; image = await createImageBitmap(file); } catch { toast('This picture can’t be read'); return; }
  const V = 260, c = h('canvas', { width: V * 2, height: V * 2, class: 'alc-cut', tabindex: '0', role: 'img', 'aria-label': 'The part of the picture that is kept. Move it with the arrow keys.' }), g = c.getContext('2d'), least = Math.min(image.width, image.height);
  let side = least, x = (image.width - side) / 2, y = Math.max(0, (image.height - side) * 0.35);
  const draw = () => { x = Math.max(0, Math.min(image.width - side, x)); y = Math.max(0, Math.min(image.height - side, y)); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, V * 2, V * 2); g.drawImage(image, x, y, side, side, 0, 0, V * 2, V * 2); };
  const zoom = h('input', { type: 'range', min: '1', max: '5', step: '0.01', value: '1', 'aria-label': 'Closer' });
  zoom.addEventListener('input', () => { const mx = x + side / 2, my = y + side / 2; side = Math.max(24, least / +zoom.value); x = mx - side / 2; y = my - side / 2; draw(); });
  let from = null; c.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY, x, y]; c.setPointerCapture(e.pointerId); }); c.addEventListener('pointermove', (e) => { if (!from) return; const k = side / c.clientWidth; x = from[2] - (e.clientX - from[0]) * k; y = from[3] - (e.clientY - from[1]) * k; draw(); }); for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, () => { from = null; });
  c.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); x += d[0] * side / 20; y += d[1] * side / 20; draw(); } });
  const box = dialog('Picture', h('div', { class: 'alc-cutbox' }, c, h('label', {}, h('span', {}, 'Closer'), zoom)), [button('Cancel', () => box.close()), button('Use it', async () => { const pic = await C.given.small({ type, data: new Uint8Array(await file.arrayBuffer()) }, { x, y, side }); box.close(); if (pic) take(pic); else toast('This picture can’t be read'); }, 'solid')]);
  draw(); c.focus();
}

// ---- paper ------------------------------------------------------------------------------------------------------------------------------------------

function print(app, people, title) {
  let how = 'list';
  const pick = (v, w, about) => { const i = h('input', { type: 'radio', name: 'alc-how', value: v, checked: v === how }); i.addEventListener('change', () => { how = v; }); return h('label', { class: 'alc-tickline' }, i, h('span', {}, w, h('small', {}, about))); };
  const box = dialog('Print', h('div', {}, h('p', {}, `${title}, ${count(people.length, 'person', 'people')}.`), h('div', { class: 'alc-hows' }, pick('list', 'As a list', 'One line for each, to keep by the phone'), pick('cards', 'As cards', 'Everything there is about each'), pick('addresses', 'Addresses only', 'To cut out for letters'))), [button('Cancel', () => box.close()), button('Print', () => { box.close(); paper(app, people, title, how); }, 'solid')]);
}
function paper(app, people, title, how) {
  document.querySelector('.alc-print')?.remove();
  const all = C.finding.usual().arrange(people, app.sort), out = h('div', { class: `alc-print ${how}` });
  const two = (l, f = (x) => x.value) => l.map((x) => h('div', {}, f(x), x.label && h('small', {}, ` ${x.label}`)));
  if (how !== 'addresses') out.append(h('h1', {}, title));
  if (how === 'list') out.append(h('table', {}, h('thead', {}, h('tr', {}, ['Name', 'Phone', 'Email', 'Address', 'Birthday'].map((s) => h('th', {}, s)))), h('tbody', {}, all.map(({ p }) => h('tr', {}, h('td', {}, h('b', {}, F.nameOf(p)), p.work[0]?.value.company && !F.isCompany(p) && h('small', {}, p.work[0].value.company)), h('td', {}, two(p.tel, (x) => C.ui.phoneSaid(x.value))), h('td', {}, two(p.mail)), h('td', {}, p.addr.map((a) => h('div', {}, F.addressLines(a.value).join(', ')))), h('td', {}, p.date.filter((d) => d.label === 'birthday').map((d) => dateSaid(d.value))))))));
  else if (how === 'cards') out.append(h('div', { class: 'cards' }, all.map(({ p }) => h('section', {}, h('div', { class: 'who' }, p.pics[0] && h('img', { src: C.ui.urlOf(p.pics[0]), alt: '' }), h('div', {}, h('b', {}, F.nameOf(p)), p.work[0] && h('div', {}, F.isCompany(p) ? '' : line('work', p.work[0])))), KINDS.filter((k) => k !== 'work').flatMap((k) => p[k].map((x) => h('p', {}, h('small', {}, upper(x.label || TITLE[k])), h('span', {}, line(k, x))))), p.note && h('p', {}, h('small', {}, 'Note'), h('span', {}, p.note))))));
  else { const l = all.flatMap(({ p }) => p.addr.map((a) => [p, a])); if (!l.length) { toast('Nobody here has an address'); return; } out.append(h('div', { class: 'cards' }, l.map(([p, a]) => h('section', {}, [F.nameOf(p), ...F.addressLines(a.value)].map((s) => h('div', {}, s)))))); }
  document.body.append(out);
  const end = () => { out.remove(); removeEventListener('afterprint', end); };
  addEventListener('afterprint', end);
  Promise.all([...out.querySelectorAll('img')].map((i) => i.decode().catch(() => {}))).then(() => globalThis.print());
}

Object.assign(C, { askCsv, readCsv });
C.panels = { askCsv, askCards, askText, report, compare, qr, crop, print, paper, check };
})();
