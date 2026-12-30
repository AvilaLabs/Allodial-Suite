// One sign for each app. They are one family with the mark of Allodial, a piece of land between four stones, and each has its
// four stones too. `node web/icons.mjs` writes them as files, which the pages of their own and other places use.
'use strict';

const APPS = (() => {
  const stones = (...at) => at.map(([x, y, r = 2.6]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  const land = (d) => `<path d="${d}" opacity=".26"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`;
  const line = (d, w = 2) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  // light, dark, drawing
  const all = {
    drive: ['Drive', '#1f7fc4', '#7ebdf0', land('M6 8.5 20.5 5 23 21.5 7.5 23z') + stones([6, 8.5, 3], [20.5, 5, 3], [23, 21.5, 3], [7.5, 23, 3])],
    docs: ['Docs', '#2459a6', '#86b3f2', land('M6.500 4.500H16.500L21.500 9.500V23.500H6.500z') + line('M11 13.300h6M11 17.800h6') + stones([6.5, 4.5], [21.5, 9.5], [21.5, 23.5], [6.5, 23.5])],
    sheets: ['Sheets', '#2d7a2f', '#83cc7f', land('M4.500 5.500H23.500V22.500H4.500z') + line('M4.500 11.500h19M4.500 17h19M12 5.500v17') + stones([4.5, 5.5], [23.5, 5.5], [23.5, 22.5], [4.5, 22.5])],
    slides: ['Slides', '#556273', '#b4c1d1', land('M4 5.500H24V18.500H4z') + line('M14 18.500v5M9.500 23.500h9') + stones([4, 5.5], [24, 5.5], [24, 18.5], [4, 18.5])],
    forms: ['Forms', '#6b45a8', '#bfa1f0', line('M13 5h10.500M13 11h7.500M13 17h10.500M13 23h6') + stones([6, 5], [6, 11], [6, 17], [6, 23])],
    notes: ['Notes', '#a98a00', '#e6cf57', land('M5 5H23V16L16 23H5z') + line('M23 16h-7v7') + stones([5, 5], [23, 5], [5, 23], [23, 16])],
    contacts: ['Contacts', '#0f6a86', '#6fc3dd', land('M4.500 23.500C5 17.500 9 15.500 14 15.500S23 17.500 23.500 23.500z') + '<circle cx="14" cy="8" r="4.600" opacity=".26"/><circle cx="14" cy="8" r="4.600" fill="none" stroke="currentColor" stroke-width="2"/>' + stones([4.5, 23.5], [23.5, 23.5])],
    calendar: ['Calendar', '#b0324f', '#f594a9', land('M4.500 6.500H23.500V23.500H4.500z') + line('M4.500 12h19') + stones([9.5, 6.5], [18.5, 6.5], [9.8, 17.8, 1.9], [18.2, 17.8, 1.9])],
    mail: ['Mail', '#3a4fb0', '#9fb0fa', land('M4 7H24V21.500H4z') + line('M4 7l10 8.500L24 7') + stones([4, 7], [24, 7], [24, 21.5], [4, 21.5])],
    photos: ['Photos', '#9b3b94', '#e79be0', land('M4.500 5H23.500V23H4.500z') + line('M4.500 20l6-6.500 5 5 3-3 5 4.500') + stones([17.6, 10.2, 2.2], [4.5, 5], [23.5, 23], [4.5, 23])],
    pdf: ['PDF', '#a83228', '#f79a8f', land('M6.500 4.500H16.500L21.500 9.500V23.500H6.500z') + '<path d="M10 13h8v5.500h-8z" opacity=".75"/>' + stones([6.5, 4.5], [21.5, 9.5], [21.5, 23.5], [6.5, 23.5])],
    messages: ['Messages', '#0b7a5c', '#5fd0ab', land('M4.500 5H23.500V18.500H13L7.500 23.500V18.500H4.500z') + stones([4.5, 5], [23.5, 5], [23.5, 18.5], [7.5, 23.5])],
  };
  const drawing = (k, colour, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" ${more}><g fill="currentColor" color="${colour}">${all[k][3].replace(/(\.\d*?)0+(?=[^\d])/g, '$1').replace(/\.(?=[^\d])/g, '')}</g></svg>`;
  return Object.fromEntries(Object.entries(all).map(([k, [name, light, dark]]) => [k, { name, light, dark,
    svg: drawing(k, `light-dark(${light}, ${dark})`, 'width="28" height="28" aria-hidden="true"'),
    file: `${drawing(k, light).replace(/ color="[^"]*"/, ' class="i"').replace('><g', `><style>.i{color:${light}}@media(prefers-color-scheme:dark){.i{color:${dark}}}</style><g`)}\n` }]));
})();
if (typeof module !== 'undefined') module.exports = APPS;
