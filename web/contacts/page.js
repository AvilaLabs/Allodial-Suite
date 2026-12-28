// Contacts on a page of its own. Files come from this computer and go back to it, and nothing is sent anywhere.
'use strict';

(() => {
const { ui } = Contacts;
let now = null, dirty = false;
const name = h('input', { class: 'alc-in alcp-title', 'aria-label': 'Name of the file', maxlength: '120', spellcheck: 'false' }), pick = h('input', { type: 'file', accept: '.alcontacts,.vcf,.vcard,.csv,.tsv', hidden: true }), holder = h('div', { class: 'alcp-holder' });
document.getElementById('app').replaceWith(h('div', { class: 'alcp' },
  h('header', {}, h('span', { class: 'brand' }, icon('app-contacts')), name, h('div', { class: 'actions' }, ui.button('New', () => leave(() => show(Contacts.blank(), 'Contacts'))), ui.button('Open', () => pick.click()), ui.button('Save', () => save(), 'solid')), pick), holder));
name.addEventListener('change', () => { now.file.name = name.value = name.value.trim() || 'Contacts'; document.title = now.file.name; });
name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) leave(() => read(f)); });
addEventListener('beforeunload', (e) => { if (dirty || now?.program.unsaved) e.preventDefault(); });

/** Asks first if something would be lost. */
function leave(go) {
  if (!dirty && !now?.program.unsaved) { go(); return; }
  const box = ui.dialog('Leave this one?', h('p', {}, 'What you have changed isn’t saved to your computer yet.'), [ui.button('Stay', () => box.close()), ui.button('Leave it', () => { box.close(); go(); }, 'solid')]);
}
async function read(f) {
  const end = /\.(\w+)$/.exec(f.name)?.[1].toLowerCase();
  try {
    let bytes = new Uint8Array(await f.arrayBuffer());
    if (end === 'csv' || end === 'tsv') { const how = await Contacts.askCsv(bytes, f.name); if (!how) return; bytes = await Contacts.readCsv(bytes, f.name, how); } else if (end !== 'alcontacts') bytes = await Contacts.imports.vcf(bytes, f.name);
    Contacts.format.read(bytes); // says what is wrong before the open book is gone
    await show(bytes, f.name.replace(/\.\w+$/, ''));
  } catch (e) { ui.toast(`${f.name} can’t be opened. ${e.message}`); }
}
async function show(bytes, title, more = {}) {
  if (now) await now.program.close();
  const file = { name: title, readonly: false, bytes, read: async () => file.bytes, save: async (b) => { file.bytes = b; if (now?.file === file) dirty = true; }, rename: async (n) => { file.name = n; }, ...more };
  now = { file, program: Contacts.open(holder, file, {}) };
  dirty = false; name.value = title; document.title = title;
  await now.program.ready;
}
async function save() { await now.program.save(); ui.give(new Blob([now.file.bytes], { type: 'application/octet-stream' }), `${now.file.name}.alcontacts`); dirty = false; }
const shown = show(Contacts.sample(), 'Contacts');
globalThis.page = { shown, show, get now() { return now; }, get app() { return now.program.app; } }; // for the tests
})();
