// Notes alone, without Drive. Works when the page is opened as a file. It keeps nothing by itself: you open a board from your
// computer and save it there again.
'use strict';
(() => {
  const N = Notes, F = N.format;
  let shown = null, name = '', bytes = null, handle = null, kept = true;
  const title = h('input', { 'aria-label': 'Name', spellcheck: 'false', oninput: () => { name = title.value.trim(); document.title = `${name || 'Board'}, Allodial Notes`; if (shown) shown.file.name = name; } });
  const says = h('span', { class: 'kept', 'aria-live': 'polite' }), stage = h('div', { style: 'min-height:0;overflow:hidden' });
  document.getElementById('alone').append(h('header', { class: 'nt-top' }, h('span', { class: 'icon icon-logo', html: ICON.logo }), h('h1', {}, title), says,
    h('div', { class: 'actions' }, h('button', { class: 'quiet', type: 'button', onclick: () => leave(() => show(N.blank(), 'New board')) }, 'New'), h('button', { class: 'quiet', type: 'button', onclick: () => leave(pick) }, 'Open'), h('button', { class: 'solid', type: 'button', onclick: save }, 'Save'))), stage);
  const state = () => { says.textContent = kept ? (handle ? 'Saved' : '') : 'Not saved to your computer yet'; };

  async function show(b, n, to = null, o = {}) {
    await shown?.close();
    bytes = b; handle = to; kept = true; name = n;
    title.value = n; document.title = `${n}, Allodial Notes`;
    const file = { name: n, readonly: !!o.readonly, read: async () => bytes, rename: async () => {}, save: async (x) => { bytes = x; if (handle) await write(); else { kept = false; state(); } }, ...o };
    shown = N.open(stage, file, {});
    shown.file = file;
    state();
  }
  async function write() { const w = await handle.createWritable(); await w.write(bytes); await w.close(); kept = true; state(); }
  /** Asks before something that isn't saved goes away. */
  function leave(then) {
    if (kept && !shown?.unsaved) return then();
    const box = h('dialog', { class: 'box' }, h('h2', {}, 'It isn’t saved'), h('p', {}, 'What you wrote is only in this window.'), h('div', { class: 'actions end' }, h('button', { class: 'quiet', onclick: () => box.close() }, 'Cancel'), h('button', { class: 'quiet', onclick: () => { box.close(); then(); } }, 'Go on without it'), h('button', { class: 'solid', onclick: async () => { box.close(); await save(); if (kept) then(); } }, 'Save')));
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
  }
  async function save() {
    await shown.save();
    bytes = F.write(shown.editor.board);
    try {
      if (!handle && window.showSaveFilePicker) handle = await showSaveFilePicker({ suggestedName: `${name || 'Board'}.alnotes`, types: [{ description: 'Board of notes', accept: { 'application/x-allodial-notes': ['.alnotes'] } }] });
      if (handle) return await write();
    } catch (e) { if (e.name === 'AbortError') return; handle = null; }
    shown.editor.download(new Blob([bytes]), `${name || 'Board'}.alnotes`);
    kept = true; state();
  }
  async function pick() {
    if (window.showOpenFilePicker) try { const [f] = await showOpenFilePicker({ types: [{ description: 'Boards of notes', accept: { 'application/octet-stream': ['.alnotes'] } }] }); return take(await f.getFile(), f); } catch (e) { if (e.name === 'AbortError') return; }
    const i = h('input', { type: 'file', accept: '.alnotes', onchange: () => i.files[0] && take(i.files[0]) });
    i.click();
  }
  async function take(file, from = null) {
    try { const b = new Uint8Array(await file.arrayBuffer()); F.read(b); await show(b, file.name.replace(/\.[^.]*$/, ''), from); } catch (e) { shown?.editor.say(e.message); }
  }
  addEventListener('beforeunload', (e) => { if (!kept || shown?.unsaved) e.preventDefault(); });

  /** A made-up board to try things out with. */
  function sample() {
    const { say, note } = F, now = Date.now(), DAY = 864e5, check = (t, o) => say(t, { is: 'check', ...o }), dot = (t, o) => say(t, { is: 'bullet', ...o }), clock = (days, h) => { const d = new Date(now + days * DAY); d.setHours(h, 0, 0, 0); return N.find.toClock(d); };
    const rich = (...l) => F.row(F.lineId(), undefined, l.map(([t, a]) => F.run(t, F.look(a))));
    const labels = new Map([['home', 'Home'], ['garden', 'Garden'], ['trip', 'Lake trip']]);
    const draw = N.pens.write, wave = (y, k, w = 4, c = 'blue') => draw(c, w, Array.from({ length: 34 }, (_, i) => [60 + i * 26, Math.round(y + Math.sin(i / 2.1 + k) * 13)]));
    const notes = [
      { title: 'Shopping', pin: 1, color: 'sand', labels: ['home'], body: [check('Oat milk'), check('Bread'), check('Tomatoes'), check('the small ones', { in: 1 }), check('Coffee', { done: 1 }), check('Dish soap', { done: 1 })] },
      { title: 'Ideas for the lake', pin: 1, color: 'sky', labels: ['trip'], body: [say('Three days are enough if we take the early train.'), dot('Swim before breakfast'), dot('Walk to the old mill'), dot('Boat, if the wind is low')], remind: { at: clock(2, 9) } },
      { title: '', body: [say('Mara says the plumber comes on Thursday between nine and eleven. Somebody has to be there.')], remind: { at: clock(1, 8) } },
      { title: 'Bread', color: 'clay', body: [say('Dough', { is: 'h2' }), say('500 g flour', { is: 'number' }), say('350 g water', { is: 'number' }), say('10 g salt', { is: 'number' }), say('a little yeast', { is: 'number' }), say(''), rich(['Leave it '], ['overnight', { b: 1 }], [' in the fridge. Bake it hot, with a lid for the first '], ['25 minutes', { b: 1 }], ['.'])] },
      { title: 'The way to the hut', labels: ['trip'], media: [{ draw: 'sampledraw', w: 1000, h: 620, strokes: [wave(470, 0), wave(510, 1.4), wave(550, 2.6), draw('ink', 9, [[90, 420], [240, 250], [330, 330], [500, 110], [690, 330], [760, 280], [920, 420]]), draw('red', 9, [[180, 420], [260, 370], [390, 385], [470, 300], [560, 290], [610, 240]]), draw('red', 9, [[590, 215], [635, 262]]), draw('red', 9, [[635, 212], [588, 266]])] }], body: [say('Left at the big stone, then up.')] },
      { title: 'Books', body: [check('The one about moss'), check('Something short for the train'), check('A cookbook for two', { done: 1 })] },
      { title: '', color: 'iris', body: [say('“You can do it later” is also a plan.')] },
      { title: 'Garden in spring', color: 'moss', labels: ['garden'], body: [say('The beds along the wall get sun from ten. Beans at the back, lettuce in front, and leave room to walk.'), say(''), rich(['Seeds from '], ['the seed library', { link: 'https://example.org/seeds' }], [' are free until March.'])] },
      { title: 'Measurements', body: [say('Window 118 × 142 cm'), say('Shelf 80 × 28 cm'), say('Door 86 cm, but only 81 inside')] },
      { title: 'Emil’s birthday', color: 'rose', labels: ['home'], body: [say('He wants the red lamp from the shop at the corner. Ask Jonas to share.')], remind: { at: clock(16, 18), every: 'year' } },
      { title: 'Questions for the landlord', body: [check('Who pays for the cellar light?'), check('Can we paint the hall?'), check('Second key', { done: 1 })] },
      { title: 'Old bicycle', away: 1, body: [say('Sold.')] },
    ].map((n, i) => note({ id: `sample${i}`, made: now - i * DAY * 1.7, at: now - i * DAY * 1.3, labels: [], media: [], ...n }));
    return F.write(F.make({ labels, notes }));
  }
  Notes.page = { show, take, sample };
  Notes.now = () => shown?.editor; // for the tests
  show(sample(), 'My notes');
})();
