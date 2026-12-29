// The page with all albums, and the small window that puts pictures into them.
'use strict';

(() => {
const P = globalThis.Photos, F = P.format, D = P.dates, { mark, button, dialog, menu, still, finger, EASE } = P.ui, { count } = P.given;

/** The pictures of an album that are in Drive, in their order. */
const inside = (app, a) => F.sorted(a, (id) => app.lib.items.get(id)?.t ?? 0).map((id) => app.lib.items.get(id)).filter(Boolean);
const coverOf = (app, a, list = inside(app, a)) => app.lib.items.get(a.cover) || list.find((i) => !i.video && !i.fact?.none) || list[0] || null;
const spanOf = (list) => { if (!list.length) return ''; let [a, b] = [Infinity, -Infinity]; for (const i of list) { a = Math.min(a, i.t); b = Math.max(b, i.t); } return D.said.date(a) === D.said.date(b) ? D.said.date(a) : D.said.span(a, b); };
/** All albums, the one with the newest picture first. */
function sorted(app) { return [...app.book.doc.albums.values()].map((a) => { let t = -Infinity, n = 0; for (const id of a.pics.keys()) { const i = app.lib.items.get(id); if (i) { n++; if (i.t > t) t = i.t; } } return { a, n, t: n ? t : (a.made || 0) / 1000 }; }).sort((x, y) => y.t - x.t || F.order(x.a.id, y.a.id)); }

function page(app) {
  const list = sorted(app), el = h('div', { class: 'alp-albums' });
  if (!app.readonly) el.append(h('button', { type: 'button', class: 'alp-card new', onclick: () => name(app, []) }, h('div', { class: 'alp-cover' }, mark('add')), h('strong', {}, 'New album')));
  for (const { a, n } of list) {
    const c = coverOf(app, a), cover = h('div', { class: 'alp-cover' }), hue = c?.fact?.hue;
    if (hue) cover.style.background = `linear-gradient(#${hue.slice(0, 3)},#${hue.slice(3)})`;
    if (c && !c.fact?.none) { const img = h('img', { alt: '', draggable: 'false' }), put = (u) => { if (u) img.src = u; }, s = app.lib.small(c); typeof s === 'string' ? put(s) : s?.then(put); cover.append(img); app.lib.sharp(c, 400).then(put).catch(() => {}); } else cover.append(mark(c ? (c.video ? 'video' : 'photos') : 'album'));
    el.append(h('button', { type: 'button', class: 'alp-card', 'data-open': a.id, onclick: () => app.go(`album:${a.id}`), oncontextmenu: (e) => { e.preventDefault(); albumActs(app, a.id, { x: e.clientX, y: e.clientY }); } }, cover, h('strong', {}, a.name || 'Album'), h('span', {}, count(n, 'picture'))));
  }
  el.addEventListener('keydown', (e) => { const all = [...el.children], i = all.indexOf(document.activeElement), per = all.filter((x) => x.offsetTop === all[0].offsetTop).length, to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + per, ArrowUp: i - per, Home: 0, End: all.length - 1 }[e.key]; if (to !== undefined && all[to]) { e.preventDefault(); all[to].focus(); } });
  return el;
}
/** Asks for a name. With pictures it is a new album with them, and with an album it gets another name. */
function name(app, ids, a = null) {
  const i = h('input', { class: 'alp-in', 'aria-label': 'Name of the album', maxlength: String(F.LIMIT.name), value: a?.name || '', placeholder: 'Name' }), ok = () => {
    const n = F.line(i.value).trim();
    box.close();
    if (a) { const b = app.book.album(a.id); if (b) app.change({ albums: [F.changed(b, { name: n })] }, 'the name'); return; }
    const made = F.joined(F.album({ id: F.newId(), name: n || 'Album', made: Date.now() }), ids);
    app.change({ albums: [made] }, 'the album', ids.length ? `${count(ids.length, 'picture')} in ${made.name}` : ''); if (!ids.length) app.go(`album:${made.id}`); else app.pick(null);
  }, box = dialog(a ? 'Rename album' : 'New album', h('div', { class: 'alp-one' }, i), [button('Cancel', () => box.close()), button(a ? 'Rename' : 'Make it', ok, 'solid')]);
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } }); i.focus(); i.select();
}
/** In which albums some pictures are, to change that. */
function pickMenu(app, near, ids) {
  const list = sorted(app);
  menu(near, [['New album', () => name(app, ids), { icon: 'add' }], list.length ? null : undefined, ...list.map(({ a }) => { const n = ids.filter((id) => a.pics.has(id)).length; return [a.name || 'Album', () => { const b = app.book.album(a.id); if (!b) return; if (n === ids.length) app.change({ albums: [F.without(b, ids)] }, 'taking them out', `Taken out of ${b.name}`); else app.into(b.id, ids); }, { check: n === ids.length ? true : n ? null : false }]; })], { right: near instanceof Element, kind: 'long' });
}
function albumActs(app, id, near) {
  const a = app.book.album(id); if (!a) return; const list = inside(app, a), ro = app.readonly;
  menu(near, [
    ['Play as a slide show', () => app.play({ what: { kind: 'albums', ids: [id] } }), { icon: 'play', off: !list.length }], ['Slide show…', () => P.show.open(app, { what: { kind: 'albums', ids: [id] } }), { icon: 'tune', off: !list.length }], ['Download', () => app.download(list.map((i) => i.id), a.name), { icon: 'save', off: !list.length }], null,
    !ro && 'Order', !ro && ['By date', () => app.change({ albums: [F.changed(app.book.album(id), { by: undefined })] }, 'the order'), { on: a.by !== 'own' }], !ro && ['Your own', () => { const b = app.book.album(id), now = F.sorted(b, (x) => app.lib.items.get(x)?.t ?? 0); if (b.by !== 'own') app.change({ albums: [now.length ? F.moved(b, now, [now[0]], now[1] ?? null) : F.changed(b, { by: 'own' })] }, 'the order', finger() ? 'Choose pictures, and then move them with the three dots' : 'Drag the pictures into the order that you want'); }, { on: a.by === 'own' }], null,
    !ro && ['Rename', () => name(app, [], a), { icon: 'edit' }], !ro && ['Delete the album', () => { app.change({ away: [id] }, 'the album', `${a.name || 'The album'} is deleted. The pictures are still there`); if (app.view === `album:${id}`) app.go('albums'); }, { icon: 'bin', danger: true }],
  ], { right: near instanceof Element });
}
P.albums = { inside, coverOf, spanOf, sorted, page, name, pickMenu, albumActs };
})();
