// Going from one program to another, and the menus above an open file.
'use strict';

/** Large signs in rows of three. An entry is [name, what happens, picture, more for the button]. */
const tiles = (list) => h('div', { class: 'tiles' }, list.map(([name, act, picture, more = {}]) => h('button', { type: 'button', onclick: act, ...more }, picture, h('span', {}, name))));

/** The arrows go through the buttons of a box as they lie on the screen. */
function arrows(box) {
  box.addEventListener('keydown', (e) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], from = document.activeElement;
    if (!way || !box.contains(from) || from.tagName === 'INPUT') return;
    e.preventDefault(); e.stopPropagation();
    const mid = (b) => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [x, y] = mid(from);
    let best = null, least = Infinity;
    for (const b of box.querySelectorAll('button:not(:disabled)')) {
      const [u, v] = mid(b), along = (u - x) * way[0] + (v - y) * way[1], aside = Math.abs((u - x) * way[1]) + Math.abs((v - y) * way[0]);
      if (b !== from && along > 4 && along + aside * 3 < least) { least = along + aside * 3; best = b; }
    }
    best?.focus();
  });
  return box;
}

/** All programs, with the favourites first. The pencil lets somebody choose and order those. */
function programs(near, leave) {
  let edit = false, held = null, moved = false;
  const box = arrows(h('div', { class: 'programs', role: 'dialog', 'aria-label': 'Programs' })), made = new Map();
  const start = async (k) => { closePopup(); if (!leave || await leave()) openApp(k); };
  const rest = () => OWN.map(([k]) => k).filter((k) => !Me.apps().includes(k));
  const press = (k) => {
    if (moved) return;
    if (!edit) return start(k);
    const now = Me.apps();
    Me.setApps(now.includes(k) ? now.filter((x) => x !== k) : [...now, k]);
    draw(); made.get(k).focus();
  };
  const tile = (k) => { if (!made.has(k)) made.set(k, tiles([[PROGRAMS[k].name, () => press(k), signOf(k), { 'data-own': k }]]).firstChild); return made.get(k); };
  const pencil = h('button', { class: 'round', onclick: () => { edit = !edit; draw(); } }), first = h('div', { class: 'tiles' }), others = h('div', { class: 'tiles' }), hint = h('p', {}, 'Press one to add it or take it out. Drag to put them in order.');
  box.append(h('section', {}, h('div', { class: 'top' }, h('h2', {}, 'Favorites'), pencil), first, hint), others);
  function draw() {
    const was = new Map([...made].filter(([, b]) => b.isConnected).map(([k, b]) => [k, b.getBoundingClientRect()]));
    box.classList.toggle('edit', edit);
    hint.hidden = !edit;
    pencil.replaceChildren(icon(edit ? 'done' : 'pencil'));
    pencil.setAttribute('aria-label', edit ? 'Done' : 'Change the favorites'); pencil.title = pencil.getAttribute('aria-label');
    first.replaceChildren(...Me.apps().map(tile)); others.replaceChildren(...rest().map(tile));
    for (const [k, b] of made) {
      const here = S.view === 'app' && S.kind === k && !edit, a = was.get(k), r = b.getBoundingClientRect();
      b.toggleAttribute('aria-current', here);
      b.setAttribute('aria-label', !edit ? PROGRAMS[k].name : Me.apps().includes(k) ? `Take ${PROGRAMS[k].name} out of the favourites` : `Add ${PROGRAMS[k].name} to the favourites`);
      if (a && !still() && k !== held && Math.abs(a.left - r.left) + Math.abs(a.top - r.top) > 1) b.animate([{ transform: `translate(${a.left - r.left}px,${a.top - r.top}px)` }, { transform: 'none' }], { duration: 200, easing: EASE });
    }
  }
  box.addEventListener('pointerdown', (e) => { moved = false; const b = e.target.closest('[data-own]'); if (edit && b) { held = b.dataset.own; b.at = [e.clientX, e.clientY]; } });
  box.addEventListener('pointermove', (e) => {
    const b = held && made.get(held);
    if (!b || (!moved && Math.hypot(e.clientX - b.at[0], e.clientY - b.at[1]) < 6)) return;
    if (!moved) { moved = true; box.setPointerCapture(e.pointerId); b.classList.add('held'); }
    const over = [...made].find(([k, o]) => { const r = o.getBoundingClientRect(); return k !== held && e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; })?.[0], now = Me.apps();
    if (!over || !now.includes(over) || performance.now() < (b.wait || 0)) return;
    b.wait = performance.now() + 220; // until the others have glided to their places
    const to = now.indexOf(over), list = now.filter((k) => k !== held);
    list.splice(to, 0, held);
    Me.setApps(list, true); draw();
  });
  const drop = () => { const b = held && made.get(held); held = null; if (moved) { b.classList.remove('held'); Me.setApps(Me.apps()); setTimeout(() => { moved = false; }); } };
  box.addEventListener('pointerup', drop); box.addEventListener('pointercancel', drop);
  draw();
  popup(near, box);
}
const programsButton = (leave) => h('button', { class: 'round apps', 'aria-label': 'Programs', title: 'Programs', 'aria-haspopup': 'dialog', onclick: (e) => programs(e.currentTarget, leave) }, icon('apps'));

/** What can be added. */
function adding(near) {
  const act = (f) => () => { closePopup(); f(); }, here = () => { if (S.view !== 'files') go('files'); };
  const kinds = Object.entries(PROGRAMS).filter(([, p]) => p.new).map(([k, p]) => { const s = p.new.replace('New ', ''); return [s.length > 13 ? p.name : s[0].toUpperCase() + s.slice(1), act(() => newFile(k)), signOf(k), { 'data-new': k, 'aria-label': p.new }]; });
  popup(near, arrows(h('div', { class: 'programs adds', role: 'dialog', 'aria-label': 'Add' },
    h('section', {}, h('div', { class: 'tiles two' }, [...tiles([
      ['Upload files', act(() => picker.click()), icon('upload')],
      ['New folder', act(() => { here(); const f = add('folder', 'New folder', undefined, 0); render(); rename(f); }), icon('files')],
      ...(Meetings.can() ? [['New meeting', act(() => Meetings.start()), icon('meet')]] : []),
      ...(Phone ? [['Take a photo', act(Phone.camera), icon('app-photos')]] : []),
    ]).childNodes])),
    tiles([...kinds, ['Text file', act(() => { here(); const f = add('text', 'Untitled.txt', words2body(''), 0); render(); view(f); }), icon('text'), { 'aria-label': 'New text file' }]]))));
}

// ---- the menus above an open file ------------------------------------------------------------------------------------------

/** A row such as File, Edit and View. `lists` gives them as they are now, as [name, lines], and a line is what `menu` takes. */
function menuRow(lists) {
  const row = h('div', { class: 'menus', role: 'menubar', 'aria-label': 'Menus' });
  let open = null, left = ['', 0]; // the one that was closed last, and when. A press on its own button closes it and shouldn't open it again
  const show = (name) => {
    const b = [...row.children].find((x) => x.dataset.name === name), lines = lists().find(([n]) => n === name)?.[1];
    if (!b || !lines) return;
    menu(b, lines);
    open = name; b.setAttribute('aria-expanded', 'true');
    popped.classList.add('of-bar');
    popped.ending = () => { open = null; left = [name, performance.now()]; b.setAttribute('aria-expanded', 'false'); };
    popped.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const all = [...row.children]; show(all[(all.indexOf(b) + d + all.length) % all.length].dataset.name); });
  };
  row.lines = (name) => lists().find(([n]) => n === name)[1];
  row.draw = () => {
    const names = lists().map(([n]) => n);
    if (names.join() === [...row.children].map((b) => b.dataset.name).join()) return;
    row.replaceChildren(...names.map((n) => h('button', { type: 'button', role: 'menuitem', 'data-name': n, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
      onpointerdown: (e) => { e.preventDefault(); e.currentTarget.shut = left[0] === n && performance.now() - left[1] < 60; }, // the text keeps the cursor
      onclick: (e) => { const b = e.currentTarget, { shut } = b; b.shut = false; if (!shut) show(n); },
      onpointerenter: () => { if (open && open !== n) show(n); } }, n)));
  };
  return row;
}

/** What Drive itself can do with an open file. `more` are the lines of the program for this menu. */
function fileLines(f, { leave, history, retitle, more = [] }) {
  const p = PROGRAMS[f.type], away = (act) => async () => { if (await leave()) act(); };
  return [
    p.new && [p.new, away(() => newFile(f.type))], p.new && [`All of ${p.name}`, away(() => goApp(f.type))], '-',
    ['Rename', retitle], ['Make a copy', away(() => copyOf(f))], ['Move to a folder', away(() => chooseFolder([f.id]))], '-',
    ...more, more.length && '-',
    ['History', history], ['Download', () => download(f, cur(f))], Servers.entry('Save to the cloud', 'file'), '-', ['Delete', away(() => remove([f.id]))],
  ];
}
async function copyOf(f) {
  const v = cur(f), bytes = await bytesOf(f, v), end = extension(v.name);
  view(putBeside(f.type, `Copy of ${withoutEnding(v.name)}${end ? `.${end}` : ''}`, bytes, v.gone ? null : v.parent));
}
