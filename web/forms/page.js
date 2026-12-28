// Forms alone, without Drive. Works when the page is opened as a file. Forms come from this computer and go back to it.
'use strict';

(() => {
const { ui } = Forms, { button, dialog, toast, menu, give } = ui;
let now = null, dirty = false;

const name = h('input', { class: 'alf-title', 'aria-label': 'Name of the file', maxlength: '120', spellcheck: 'false' }), holder = h('div', { class: 'alf-holder' });
const pick = h('input', { type: 'file', accept: '.alform', hidden: true });
document.getElementById('app').replaceWith(h('div', { class: 'alf-alone' }, h('header', {}, icon('app-forms'), name, h('div', { class: 'actions' },
  button('New', (e) => menu(e.currentTarget, [['Empty form', () => leave(() => show(Forms.blank(), 'Untitled'))], null, ...Forms.TEMPLATES.map((t) => [t.name, () => leave(() => show(Forms.write(t.make()), t.name))])], { right: true })), button('Open', () => pick.click()), button('Save', () => save()))), pick, holder));

name.addEventListener('change', () => { now.file.name = name.value = name.value.trim() || 'Untitled'; document.title = `${name.value}, Allodial Forms`; });
name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) leave(() => take(f)); });
addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); leave(() => take(f)); } });
addEventListener('beforeunload', (e) => { if (dirty || now?.program.unsaved) e.preventDefault(); });
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });

/** Asks first if something would be lost. */
async function leave(go) {
  await now?.program.save();
  if (!dirty) { go(); return; }
  const box = dialog('Leave this one?', h('p', {}, 'What you have changed isn’t saved to your computer yet.'), [button('Stay', () => box.close()), button('Leave it', () => { box.close(); go(); }, 'solid')]);
}
async function take(f) {
  try { const b = new Uint8Array(await f.arrayBuffer()); Forms.read(b); await show(b, f.name.replace(/\.\w+$/, '')); } catch (e) { toast(`${f.name} can’t be opened. ${e.message}`); }
}
async function show(bytes, title, more = {}) {
  const old = now, file = { name: title, readonly: false, bytes, read: async () => file.bytes, save: async (b) => { file.bytes = b; if (now?.file === file) dirty = true; }, rename: async (n) => { file.name = n; if (now?.file === file) { name.value = n; document.title = `${n}, Allodial Forms`; } }, ...more };
  if (old) await old.program.close();
  now = { file, program: Forms.open(holder, file, more.options || {}) };
  dirty = false; name.value = title; document.title = `${title}, Allodial Forms`;
  await now.program.ready;
}
async function save() { await now.program.save(); give(new Blob([now.file.bytes], { type: 'application/octet-stream' }), `${now.file.name}.${Forms.ending}`); dirty = false; }
const shown = show(Forms.write(Forms.sample()), 'Garden day in spring');
globalThis.page = { shown, show, get now() { return now; }, get app() { return now.program.app; } }; // for the tests
})();
