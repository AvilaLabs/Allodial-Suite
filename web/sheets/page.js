// Sheets on a page of its own. Files come from this computer and go back to it, and nothing is sent anywhere.
'use strict';

(() => {
const { ui } = Sheets, KIND = { alsheet: 'application/octet-stream', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv' };
let now = null, dirty = false;

const name = h('input', { class: 'als-title', 'aria-label': 'Name of the file', maxlength: '120', spellcheck: 'false' });
const pick = h('input', { type: 'file', accept: '.alsheet,.xlsx,.csv,.tsv,.txt', hidden: true });
const holder = h('div', { class: 'als-holder' });
const button = (text, act, kind = 'quiet') => h('button', { class: kind, onclick: act }, text);
document.getElementById('app').replaceWith(h('div', { class: 'als-page' },
  h('header', {}, h('span', { class: 'brand' }, icon('app-sheets')), name, h('div', { class: 'actions' }, button('New', (e) => ui.menu(e.currentTarget, [['Empty sheet', () => leave(() => show(Sheets.blank(), 'New sheet'))], null, ...Sheets.TEMPLATES.map((t) => [t.name, () => leave(() => show(t.make(), t.name))])], { right: true })), button('Open', () => pick.click()), button('Save', (e) => saving(e.currentTarget), 'solid')), pick), holder));

name.addEventListener('change', () => { now.file.name = name.value = name.value.trim() || 'New sheet'; document.title = now.file.name; });
name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) leave(() => read(f)); });
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); leave(() => read(f)); } });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save('alsheet'); } });

/** Asks first if something would be lost. */
function leave(go) {
  if (!dirty) { go(); return; }
  const box = ui.dialog('Leave this one?', h('p', {}, 'What you have changed isn’t saved to your computer yet.'), [button('Stay', () => box.close()), button('Leave it', () => { box.close(); go(); }, 'solid')]);
}
async function read(f) {
  const end = /\.(\w+)$/.exec(f.name)?.[1].toLowerCase(), title = f.name.replace(/\.\w+$/, '');
  if (f.size > 200e6) { ui.toast('This file is too large to be opened here'); return; }
  try {
    const bytes = new Uint8Array(await f.arrayBuffer()), text = end === 'csv' || end === 'tsv' || end === 'txt', o = text ? await Sheets.askCsv(bytes, f.name) : {}; if (!o) return;
    const left = [], own = end === 'alsheet' ? bytes : text ? await Sheets.readCsv(bytes, f.name, o) : await (Sheets.imports[end] || Sheets.imports.csv)(bytes, f.name, { left });
    Sheets.readFile(own); // says what is wrong before the open sheet is gone
    await show(own, title);
    if (left.length) { const box = ui.dialog('Not everything came along', [h('p', {}, 'These things in the file are missing here or work differently. The file itself isn’t changed.'), h('ul', { class: 'als-left' }, left.map((t) => h('li', {}, t[0].toUpperCase() + t.slice(1))))], [button('Close', () => box.close(), 'solid')]); }
  } catch (e) { ui.toast(`${f.name} can’t be opened. ${e.message}`); }
}
async function show(bytes, title) {
  const old = now;
  const file = { name: title, readonly: false, bytes, read: async () => file.bytes, save: async (b) => { file.bytes = b; if (now?.file === file) dirty = true; }, rename: async (n) => { file.name = n; } };
  if (old) await old.program.close();
  now = { file, program: Sheets.open(holder, file, {}) };
  dirty = false;
  name.value = title; document.title = title;
  await now.program.ready;
}
function saving(near) {
  ui.menu(near, [['As an Allodial sheet', () => save('alsheet'), { keys: '.alsheet' }], ['For Excel', () => save('xlsx'), { keys: '.xlsx' }], ['This sheet as text', () => save('csv'), { keys: '.csv' }]], { right: true });
}
async function save(end) {
  const { view } = now.program.sheet;
  if (view.editing && !view.commit()) return;
  await view.flush();
  let blob;
  try {
    if (end === 'csv') { const { text, guarded } = Sheets.sheetCsv(view.book, view.sheet); blob = new Blob([text], { type: KIND.csv }); if (guarded) ui.toast(`${Sheets.countOf(guarded, 'cell')} got a ’ in front, because another program could have run ${guarded === 1 ? 'it' : 'them'} as a formula`); } else blob = end === 'alsheet' ? new Blob([now.file.bytes], { type: KIND.alsheet }) : await Sheets.exports[end](now.file.bytes, now.file.name);
  } catch (e) { ui.toast(`This couldn’t be saved. ${e.message}`); return; }
  const a = h('a', { href: URL.createObjectURL(blob), download: `${now.file.name.replace(/[\\/:*?"<>|]/g, ' ')}.${end}` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  if (end === 'alsheet') dirty = false;
}
const shown = show(Sheets.sample(), 'The corner bakery');
globalThis.page = { shown, show, get now() { return now; } }; // for the tests
})();
