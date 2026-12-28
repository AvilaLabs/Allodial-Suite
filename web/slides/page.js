// Slides alone, without Drive. Works when the page is opened as a file. It keeps nothing by itself: you open a deck from your
// computer and save it there again.
'use strict';
(() => {
  const P = Slides, F = P.format;
  let shown = null, name = '', bytes = null, handle = null, kept = true;
  const title = h('input', { 'aria-label': 'Name', spellcheck: 'false', oninput: () => { name = title.value.trim(); document.title = `${name || 'Presentation'}, Allodial Slides`; if (shown) shown.file.name = name; } });
  const says = h('span', { class: 'kept', 'aria-live': 'polite' }), stage = h('div', { style: 'min-height:0;overflow:hidden' });
  const TYPES = [{ description: 'Presentation', accept: { 'application/x-allodial-slides': ['.alslides'] } }];
  document.getElementById('alone').append(h('header', { class: 'sl-top' }, h('span', { class: 'icon icon-logo', html: ICON.logo }), h('h1', {}, title), says,
    h('div', { class: 'actions' }, h('button', { class: 'quiet', type: 'button', onclick: () => leave(() => show(P.blank(), 'New presentation')) }, 'New'), h('button', { class: 'quiet', type: 'button', onclick: () => leave(pick) }, 'Open'), h('button', { class: 'solid', type: 'button', onclick: save }, 'Save'))), stage);
  const state = () => { says.textContent = kept ? (handle ? 'Saved' : '') : 'Not saved to your computer yet'; };

  async function show(b, n, to = null) {
    await shown?.close();
    bytes = b; handle = to; kept = true; name = n;
    title.value = n; document.title = `${n}, Allodial Slides`;
    const file = { name: n, readonly: false, read: async () => bytes, rename: async () => {}, save: async (x) => { bytes = x; if (handle) await write(); else { kept = false; state(); } } };
    shown = P.open(stage, file, {});
    shown.file = file;
    state();
    await shown.ready;
  }
  async function write() { const w = await handle.createWritable(); await w.write(bytes); await w.close(); kept = true; state(); }
  /** Asks before something that isn't saved goes away. */
  function leave(then) {
    if (kept) return then();
    const box = h('dialog', { class: 'box' }, h('h2', {}, 'It isn’t saved'), h('p', {}, 'What you changed is only in this window.'), h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'quiet', onclick: () => { box.close(); then(); } }, 'Go on without it'), h('button', { class: 'solid', onclick: async () => { box.close(); await save(); if (kept) then(); } }, 'Save')));
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
  }
  async function save() {
    await shown.save();
    bytes = F.write(shown.editor.deck);
    try {
      if (!handle && window.showSaveFilePicker) handle = await showSaveFilePicker({ suggestedName: `${name || 'Presentation'}.alslides`, types: TYPES });
      if (handle) return await write();
    } catch (e) { if (e.name === 'AbortError') return; handle = null; }
    const a = h('a', { href: URL.createObjectURL(new Blob([bytes])), download: `${name || 'Presentation'}.alslides` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    kept = true; state();
  }
  async function pick() {
    if (window.showOpenFilePicker) try { const [f] = await showOpenFilePicker({ types: [{ description: 'Presentations', accept: { 'application/octet-stream': ['.alslides', '.pptx', '.md'] } }] }); return take(await f.getFile(), f); } catch (e) { if (e.name === 'AbortError') return; }
    const i = h('input', { type: 'file', accept: '.alslides,.pptx,.md', onchange: () => i.files[0] && take(i.files[0]) });
    i.click();
  }
  async function take(file, from = null) {
    const [, n, end = ''] = /^(.*?)(?:\.([a-z0-9]+))?$/i.exec(file.name), kind = end.toLowerCase(), b = new Uint8Array(await file.arrayBuffer());
    try {
      if (kind === P.ending) { F.read(b); return await show(b, n, from); }
      if (!P.imports[kind]) throw new Error('Slides opens .alslides, .pptx and .md files.');
      await show(await P.imports[kind](b, n), n);
      kept = false; state();
    } catch (e) { shown?.editor.tell('says', e.message); }
  }
  addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files') && !e.target.closest?.('.sl-area')) e.preventDefault(); });
  addEventListener('drop', (e) => { if (e.defaultPrevented || !e.dataTransfer.files.length) return; e.preventDefault(); leave(() => take(e.dataTransfer.files[0])); });
  addEventListener('beforeunload', (e) => { if (!kept) e.preventDefault(); });
  P.page = { show, take };
  P.now = () => shown?.editor; // for the tests
  show(P.sample(), 'Courtyard garden');
})();
