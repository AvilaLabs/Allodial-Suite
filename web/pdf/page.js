// Allodial PDF alone, without Drive. Works when the page is opened as a file. Files come from this computer and go back to it.
'use strict';

(() => {
const { ui } = Pdf, { button, dialog, toast, give } = ui;
let now = null, dirty = false;

const name = h('input', { class: 'alpdf-title', 'aria-label': 'Name of the file', maxlength: '120', spellcheck: 'false' }), holder = h('div', { class: 'alpdf-holder' });
const pick = h('input', { type: 'file', accept: '.pdf,application/pdf,image/*', hidden: true });
document.getElementById('app').replaceWith(h('div', { class: 'alpdf-alone' }, h('header', {}, h('span', { class: 'icon icon-logo', html: Pdf.icon }), name, h('div', { class: 'actions' },
  button('New', () => leave(() => show(Pdf.blank(), 'Untitled'))), button('Open', () => pick.click()), button('Save', () => save()))), pick, holder));

name.addEventListener('change', () => { now.file.name = name.value = name.value.trim() || 'Untitled'; document.title = `${name.value}, Allodial PDF`; });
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
  try {
    const b = new Uint8Array(await f.arrayBuffer()), end = (/\.(\w+)$/.exec(f.name) || [])[1]?.toLowerCase(), made = Pdf.imports[end] && Pdf.find(b, '%PDF', 0, 1100) < 0;
    await show(made ? await Pdf.imports[end](b) : b, f.name.replace(/\.\w+$/, '')); if (made) dirty = true;
  } catch (e) { toast(`${f.name} can’t be opened. ${e.message}`); }
}
async function show(bytes, title, more = {}) {
  const old = now, file = { name: title, readonly: false, bytes, read: async () => file.bytes, save: async (b) => { file.bytes = b; if (now?.file === file) dirty = true; }, rename: async (n) => { file.name = n; if (now?.file === file) { name.value = n; document.title = `${n}, Allodial PDF`; } }, ...more };
  if (old) await old.program.close();
  now = { file, program: Pdf.open(holder, file, more.options || {}) };
  dirty = false; name.value = title; document.title = `${title}, Allodial PDF`;
  await now.program.ready;
}
async function save() { await now.program.save(); give(new Blob([now.file.bytes], { type: 'application/octet-stream' }), `${now.file.name}.${Pdf.ending}`); dirty = false; }
const shown = show(Pdf.sample(), 'Lease');
globalThis.page = { shown, show, get now() { return now; }, get app() { return now.program.app; } }; // for the tests
})();
