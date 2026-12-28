// Photos on a page of its own, with made-up pictures in a Drive that is only in memory. Nothing is sent anywhere.
'use strict';

(() => {
const holder = h('div', { class: 'alpp-holder' }); let now = null;
document.getElementById('app').replaceWith(h('div', { class: 'alpp' }, h('header', {}, h('span', { class: 'brand' }, icon('app-photos'), 'Allodial Photos')), holder));
addEventListener('beforeunload', (e) => { if (now?.program.unsaved) e.preventDefault(); });
async function show(drive, bytes = Photos.blank(), more = {}) {
  if (now) await now.program.close();
  const file = { name: 'Photos', readonly: false, bytes, read: async () => file.bytes, save: async (b) => { file.bytes = b; file.saves = (file.saves || 0) + 1; }, rename: async () => {}, ...more };
  now = { file, drive, program: Photos.open(holder, file, { drive }) };
  await now.program.ready;
}
const many = Math.min(50000, +/many=(\d+)/.exec(location.search)?.[1] || 90), list = location.search.includes('empty') ? [] : Photos.madeUp(many), F = Photos.format, ids = list.map((x) => x.id);
const doc = F.make(); if (ids.length > 40) for (const [id, name, a, b] of [['coast', 'The coast', 3, 17], ['winter', 'Winter walks', 20, 34]]) doc.albums.set(id, F.joined(F.album({ id, name, made: 1 }), ids.slice(a, b)));
if (ids.length > 40) for (const [i, o] of [[1, { star: 1, note: 'The last evening before we drove home' }], [6, { star: 1 }], [24, { star: 1 }]]) doc.pics.set(ids[i], F.pic({ id: ids[i], ...o }));
const shown = location.search.includes('wait') ? Promise.resolve() : show(Photos.stand(list), F.write(doc));
globalThis.page = { shown, show, holder, get now() { return now; }, get app() { return now?.program.app; } }; // for the tests
})();
