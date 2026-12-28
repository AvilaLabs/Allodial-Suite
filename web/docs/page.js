// Docs alone, without Drive. Works when the page is opened as a file. It keeps nothing by itself: you open a document from your
// computer and save it there again.
'use strict';
(() => {
  const D = Docs, F = D.format, E = D.edit;
  let shown = null, name = '', bytes = null, handle = null, kept = true;
  const title = h('input', { 'aria-label': 'Name', spellcheck: 'false', oninput: () => { name = title.value.trim(); document.title = `${name || 'Document'}, Allodial Docs`; if (shown) shown.file.name = name; } });
  const says = h('span', { class: 'kept', 'aria-live': 'polite' }), stage = h('div', { style: 'min-height:0;overflow:hidden' });
  const TYPES = [{ description: 'Document', accept: { 'application/x-allodial-docs': ['.aldoc'] } }];
  document.getElementById('alone').append(h('header', { class: 'docs-top' }, icon('app-docs'), h('h1', {}, title), says,
    h('div', { class: 'actions' }, h('button', { class: 'quiet', type: 'button', onclick: () => leave(() => show(D.blank(), 'New document')) }, 'New'), h('button', { class: 'quiet', type: 'button', onclick: () => leave(pick) }, 'Open'), h('button', { class: 'solid', type: 'button', onclick: save }, 'Save'))), stage);
  const state = () => { says.textContent = kept ? (handle ? 'Saved' : '') : 'Not saved to your computer yet'; };

  async function show(b, n, to = null) {
    await shown?.close();
    bytes = b; handle = to; kept = true; name = n;
    title.value = n; document.title = `${n}, Allodial Docs`;
    const file = { name: n, readonly: false, read: async () => bytes, rename: async () => {}, save: async (x) => { bytes = x; if (handle) await write(); else { kept = false; state(); } } };
    shown = D.open(stage, file, {});
    shown.file = file;
    state();
  }
  async function write() { const w = await handle.createWritable(); await w.write(bytes); await w.close(); kept = true; state(); }
  /** Asks before something that isn't saved goes away. */
  function leave(then) {
    if (kept) return then();
    const box = h('dialog', { class: 'box' }, h('h2', {}, 'It isn’t saved'), h('p', {}, 'What you wrote is only in this window.'), h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'quiet', onclick: () => { box.close(); then(); } }, 'Go on without it'), h('button', { class: 'solid', onclick: async () => { box.close(); await save(); if (kept) then(); } }, 'Save')));
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
  }
  async function save() {
    const { editor } = shown;
    editor.settle();
    await editor.save();
    bytes = F.write(editor.doc);
    try {
      if (!handle && window.showSaveFilePicker) handle = await showSaveFilePicker({ suggestedName: `${name || 'Document'}.aldoc`, types: TYPES });
      if (handle) return await write();
    } catch (e) { if (e.name === 'AbortError') return; handle = null; }
    const a = h('a', { href: URL.createObjectURL(new Blob([bytes])), download: `${name || 'Document'}.aldoc` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    kept = true; state();
  }
  async function pick() {
    if (window.showOpenFilePicker) try { const [f] = await showOpenFilePicker({ types: [{ description: 'Documents', accept: { 'application/octet-stream': ['.aldoc', '.docx', '.md', '.txt'] } }] }); return take(await f.getFile(), f); } catch (e) { if (e.name === 'AbortError') return; }
    const i = h('input', { type: 'file', accept: '.aldoc,.docx,.md,.markdown,.txt', onchange: () => i.files[0] && take(i.files[0]) });
    i.click();
  }
  async function take(file, from = null) {
    const [, n, end = ''] = /^(.*?)(?:\.([a-z0-9]+))?$/i.exec(file.name), kind = end.toLowerCase(), b = new Uint8Array(await file.arrayBuffer());
    try {
      if (kind === 'aldoc') { F.read(b); return await show(b, n, from); }
      if (!D.imports[kind]) throw new Error('Docs opens .aldoc, .docx, .md and .txt files.');
      const left = [];
      await show(await D.imports[kind](b, n, { left }), n);
      kept = false; state();
      if (left.length) {
        const box = h('dialog', { class: 'box' }, h('h2', {}, 'Not everything came along'), h('p', {}, 'Your file has these things, and Docs leaves them out or shows them in another way. The file itself is as it was.'), h('ul', { class: 'docs-left' }, left.map((t) => h('li', {}, t))), h('div', { class: 'actions end' }, h('button', { class: 'solid', onclick: () => box.close() }, 'All right')));
        box.addEventListener('close', () => { box.remove(); shown?.editor.focus(); });
        document.body.append(box);
        box.showModal();
      }
    } catch (e) { shown?.editor.tell('says', e.message); }
  }
  addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files') && !e.target.closest?.('.docs-edit')) e.preventDefault(); });
  addEventListener('drop', (e) => { if (e.defaultPrevented || !e.dataTransfer.files.length) return; e.preventDefault(); leave(() => take(e.dataTransfer.files[0])); });
  addEventListener('beforeunload', (e) => { if (!kept) e.preventDefault(); });
  Docs.page = { show, take };
  Docs.now = () => shown?.editor; // for the tests

  const SAMPLE = `# A garden for the courtyard

This is a made-up document to try things out with. Write in it, change it, or open one of your own.

## What we want

The courtyard behind the house has been gravel for years. Four families look down on it, and nobody goes there. With **about forty square metres** and *six hours of sun* in summer, there is room for more than a place to keep bicycles[^1].

- Beds along the south wall, for herbs and tomatoes
- One tree that stays small
    - An apple on a weak rootstock, or
    - a serviceberry, which needs less care
- A table for eight

## What it costs

| What | How much | Who |
| --- | --- | --- |
| Soil, four cubic metres | 280 | Mara |
| Wood for the beds | 190 | Jonas |
| The tree | 85 | all of us |
| Table and benches, used | 150 | Emil |

That is 705 together, or about 176 for each family. The soil comes by lorry, so somebody has to be there to open the gate.

## Before the first day

- [x] Ask the owner
- [x] Look where the water pipe runs
- [ ] Order the soil
- [ ] Find somebody with a van

> The best time to plant a tree was twenty years ago. The second best is a Saturday when everyone is home.

## How we share the work

Watering is the part that everyone forgets. Each family takes a week, and whoever goes away swaps with a neighbour. In July and August it has to be done *every evening*, as the beds are small and dry out fast.

1. Water early in the morning or after sunset.
2. Pick what is ripe, and leave some for the others.
3. Close the tap. It drips.

[^1]: The bicycles get a rack next to the cellar door.
`;
  const doc = D.read.markdown(SAMPLE);
  show(F.write({ ...doc, footer: ['', '{page}', ''] }), 'Courtyard garden');
})();
