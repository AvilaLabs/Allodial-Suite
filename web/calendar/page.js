// The calendar on a page of its own. Files come from this computer and go back to it, and nothing is sent anywhere.
'use strict';

(() => {
let now = null, dirty = false;
const name = h('input', { class: 'alcal-page-name', 'aria-label': 'Name of the file', maxlength: '120', spellcheck: 'false' }), pick = h('input', { type: 'file', accept: '.alcal,.ics,.ical,.zip', hidden: true }), holder = h('div', { class: 'alcal-holder' });
const button = (text, act, kind = 'quiet') => h('button', { type: 'button', class: kind, onclick: act }, text);
document.getElementById('app').replaceWith(h('div', { class: 'alcal-page' }, h('header', {}, h('span', { class: 'brand' }, icon('app-calendar')), name, h('div', { class: 'actions' }, button('New file', () => leave(() => show(Calendar.blank(), 'My calendar'))), button('Open', () => pick.click()), button('Save', () => save(), 'quiet edge'))), holder, pick));

name.addEventListener('change', () => { now.file.name = name.value = name.value.trim() || 'My calendar'; document.title = now.file.name; });
name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) leave(() => read(f)); });
addEventListener('beforeunload', (e) => { if (dirty || now?.program.unsaved) e.preventDefault(); });
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });

const layer = () => now.program.app.layer;
/** Asks first if something would be lost. */
function leave(go) {
  if (!dirty && !now?.program.unsaved) { go(); return; }
  const box = layer().dialog('Leave this one?', h('p', {}, 'What you have changed isn’t saved to your computer yet.'), [button('Stay', () => box.close()), button('Leave it', () => { box.close(); go(); }, 'solid')]);
}
async function read(f) {
  const end = /\.(\w+)$/.exec(f.name)?.[1].toLowerCase();
  try {
    if (f.size > 200e6) throw new Error('It is too large.');
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (end !== 'alcal') { await show(Calendar.blank(), f.name.replace(/\.\w+$/, '')); now.program.app.importing([f]); return; }
    Calendar.readFile(bytes); // says what is wrong before the open calendar is gone
    await show(bytes, f.name.replace(/\.\w+$/, ''));
  } catch (e) { layer().toast(`${f.name} can’t be opened. ${e.message}`); }
}
async function show(bytes, title, options) {
  const old = now, file = { name: title, readonly: !!options?.readonly, bytes, read: async () => file.bytes, save: async (b) => { file.bytes = b; if (now?.file === file) dirty = true; }, rename: async (n) => { file.name = n; } };
  if (old) await old.program.close();
  now = { file, program: Calendar.open(holder, file, options) }; dirty = false; name.value = title; document.title = title;
  await now.program.ready;
}
async function save() {
  await now.program.save();
  const a = h('a', { href: URL.createObjectURL(new Blob([now.file.bytes], { type: 'application/octet-stream' })), download: `${now.file.name.replace(/[\\/:*?"<>|]/g, ' ')}.alcal` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); dirty = false;
}
const shown = show(Calendar.sample(), 'My calendar');
globalThis.page = { shown, show, get now() { return now; } }; // for the tests
})();
