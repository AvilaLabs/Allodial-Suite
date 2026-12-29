// The made-up files. Every file is a list of versions, oldest first, just as the real base keeps them, so
// "how it was on Tuesday" is only a question of which version was the newest then.
'use strict';

const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const QUOTA = 50e9;

function madeUpFiles() {
  const files = new Map(), start = Date.now();
  let n = 0;
  const ago = (d) => start - d * DAY;
  // What these programs show in their small pictures is made by them, as soon as they are there.
  const made = (kind, look) => { const body = {}; loaded(kind).then((P) => { Object.assign(body, look(P)); render(); }); return body; };
  // steps: [days ago, on which computer, what changed]
  function put(type, name, parent, size, steps, more = {}) {
    const id = 'f' + ++n, v = [];
    for (const [days, by, change = {}, act] of steps) {
      const last = v[v.length - 1] || { name, parent, gone: false, size, body: more.body };
      v.push({ ...last, ...change, t: ago(days), by, act: act || (v.length ? 'edited' : 'added') });
    }
    const f = { id, type, v, sync: { state: 'safe' }, ...more };
    delete f.body;
    files.set(id, f);
    return id;
  }
  const L = 'Laptop', D = 'Desktop', W = 'This browser';

  const house = put('folder', 'House', null, 0, [[88, D]]);
  const pics = put('folder', 'Photos', null, 0, [[88, D]]);
  const work = put('folder', 'Work', null, 0, [[86, L]]);
  const rec = put('folder', 'Recipes', null, 0, [[61, L]]);
  const tax = put('folder', 'Taxes 2026', null, 0, [[33, D]]);
  const coast = put('folder', 'Coast, October', pics, 0, [[70, D]]);

  const letter = [
    'Dear Ana,\n\nThe apples came in early this year. We picked four crates on Sunday and there are still more on the tree by the gate.',
    'Dear Ana,\n\nThe apples came in early this year. We picked four crates on Sunday and there are still more on the tree by the gate.\n\nI fixed the fence where the deer got through. It took two days and most of my patience.',
    'Dear Ana,\n\nThe apples came in early this year. We picked four crates on Sunday and there are still more on the tree by the gate. Come before the first frost if you want any.\n\nI fixed the fence where the deer got through. It took two days and most of my patience.\n\nThe spare room is ready. The stove smokes a little when the wind is from the north, so bring a sweater.\n\nWrite back when you know the train.',
  ];
  put('text', 'Letter to Ana.txt', null, 1200, [[9.2, L, { body: { text: letter[0] }, size: 131 }], [6.1, D, { body: { text: letter[1] }, size: 222 }], [1.3, L, { body: { text: letter[2] }, size: 460 }]]);
  put('text', 'Packing list.txt', null, 190, [[4, L, { body: { text: 'Passport\nCharger\nRain jacket\nTwo books\nCoffee filters' } }], [0.12, W, { body: { text: 'Passport\nCharger\nRain jacket\nTwo books\nCoffee filters\nThe small torch\nAna\'s jar' }, size: 80 }]]);
  put('sheet', 'Budget 2027.alsheet', null, 48e3, [[30, D], [12, D, { size: 51e3 }], [2.2, L, { size: 52400 }]], {
    body: { rows: [['Month', 'In', 'Out'], ['January', '4,200', '3,110'], ['February', '4,200', '2,940'], ['March', '4,350', '3,480'], ['April', '4,350', '3,020'], ['May', '4,350', '2,870'], ['June', '4,350', '4,900'], ['July', '4,500', '3,300'], ['August', '4,500', '3,150']] },
  });
  put('pdf', 'Train tickets.pdf', null, 184e3, [[3.1, W]], { body: { title: 'Two seats, window', paras: ['Coach 7, seats 41 and 42. Leaves at 08:12 from platform 3.', 'Change at the junction, 14 minutes. The second train has no dining car.', 'Show this page on your phone or on paper.'] } });
  put('image', 'Orchard.jpg', null, 3.4e6, [[8.4, L]], { body: { seed: 2 } });

  // Two edits that never heard of each other.
  const fence = 'Fence, north side\n\n12 posts\n36 metres of wire\n1 gate, 90 cm\n\nStart on Saturday if it is dry.';
  put('text', 'Fence plan.txt', null, 110, [[15, D, { body: { text: fence } }], [0.4, L, { body: { text: fence.replace('12 posts', '14 posts').replace('36', '42') } }]], {
    clash: { by: D, t: ago(0.35), size: 128, body: { text: fence.replace('90 cm', '120 cm, so the cart fits').replace('Saturday', 'Sunday') } },
  });

  put('pdf', 'Lease.pdf', house, 412e3, [[87, D]], { body: { title: 'Lease', paras: ['This lease covers the house, the yard behind it and the shed.', 'The rent is due on the first of the month. A month\'s notice is needed from either side.', 'The tenant may keep bees.'] } });
  put('image', 'Floor plan.png', house, 1.1e6, [[85, D]], { body: { seed: 4 } });
  put('text', 'Meter readings.txt', house, 300, [[60, L, { body: { text: 'October\nWater 1182\nPower 40211' } }], [30, L, { body: { text: 'October\nWater 1182\nPower 40211\n\nNovember\nWater 1190\nPower 40498' } }], [1, L, { body: { text: 'October\nWater 1182\nPower 40211\n\nNovember\nWater 1190\nPower 40498\n\nDecember\nWater 1199\nPower 40860' } }]]);
  put('pdf', 'Boiler manual.pdf', house, 8.2e6, [[80, D]], { body: { title: 'Boiler manual', paras: ['Read this before you light it.', 'If the pilot goes out, wait five minutes, then hold the knob down and press the red button until it catches.', 'Have it looked at once a year.'] } });
  put('doc', 'Letter to the council.aldoc', house, 23e3, [[41, L], [39, L, { size: 24e3 }]], { body: { title: 'About the hedge', paras: ['Dear council, the hedge along the lane belongs to us and we would like to keep it.'] } });
  put('pdf', 'Old insurance.pdf', house, 640e3, [[84, D], [20, L, { gone: true }, 'deleted']], { body: { title: 'Insurance 2024', paras: ['This one has run out.'] } });

  const names = ['First light', 'Cliff path', 'Low tide', 'After the rain', 'Lighthouse hill', 'Evening', 'Two bays', 'Fog', 'Last day'];
  const sea = names.map((name, i) => put('image', `${name}.jpg`, coast, 2.6e6 + (i * 737e3) % 3e6, [[70 - i * 0.2, D]], { body: { seed: i + 20 } }));
  ['Snow on the ridge', 'The lake in May', 'Night drive', 'Garden wall', 'Harvest', 'Long shadow', 'Pass road'].forEach((name, i) =>
    put('image', `${name}.jpg`, i === 3 ? null : pics, 3.1e6 + (i * 911e3) % 2.4e6, i === 3 ? [[50, D], [24, L, { parent: pics }, 'moved']] : [[60 - i * 7, i % 2 ? L : D]], { body: { seed: i + 40 } }));
  put('video', 'Harbour film.mov', pics, 2.31e9, [[0.2, W]], {
    body: { seed: 47 },
    sync: { state: 'stuck', p: 0.62, why: 'The tab was closed while this was on its way. Pick the file again and it carries on from 62%.', fix: 'Pick the file' },
  });

  put('sheet', 'Invoices.alsheet', work, 88e3, [[82, L], [51, L, { size: 91e3 }], [22, D, { size: 97e3 }], [5, L, { size: 99e3 }]], { body: { rows: [['No.', 'For', 'Sum'], ['101', 'Orchard survey', '1,400'], ['102', 'Boundary stones', '380'], ['103', 'Two site plans', '960'], ['104', 'Drone day', '720']] } });
  put('doc', 'Proposal, river plot.aldoc', work, 61e3, [[26, L], [14, L, { size: 66e3 }], [5.4, D, { size: 71e3 }]], { body: { title: 'River plot', paras: ['We would measure the plot in two days and set four stones.', 'The river has moved since 1954, so the eastern line needs a second look.'] } });
  put('form', 'Garden day in spring.alform', null, 9e3, [[4, D], [1.2, L, { size: 11e3 }]], { body: made('form', (P) => P.preview(P.write(P.sample()))) });
  put('deck', 'Courtyard garden.alslides', null, 21e3, [[3, D]], { body: { title: 'A garden for the courtyard', paras: ['What it could be, and what we need for it'] } });
  put('note', 'Notes.alnotes', null, 5e3, [[21, L], [0.4, D, { size: 6e3 }]], { body: { title: 'Before the trip', paras: ['Water the tomatoes. Ask next door for the ladder.', 'The spare key is with Ruth.'] } });
  put('calendar', 'Calendar.alcal', null, 12e3, [[40, D], [1, L, { size: 13e3 }]], { body: made('calendar', (P) => P.preview(P.sample())) });
  put('contacts', 'Contacts.alcontacts', null, 24e3, [[33, D], [3, L, { size: 26e3 }]], { body: made('contacts', (P) => P.preview(P.sample())) });
  put('photos', 'Photos.alphotos', null, 4e3, [[30, D], [2, L]], { body: made('photos', (P) => { const bytes = P.sample(sea); return { ...P.preview(bytes), bytes }; }) });
  put('zip', 'Site photos.zip', work, 1.24e9, [[19, D]]);
  put('text', 'Calls.txt', work, 240, [[17, L, { body: { text: 'Ask about the old map.\nThe gate code is on the back of the letter.' } }], [2.6, L, { body: { text: 'Ask about the old map. Done.\nThe gate code is on the back of the letter.\nRing the river people on Tuesday.' } }]]);
  put('zip', 'Drone, raw.zip', work, 5.9e9, [[21, D]]);
  put('zip', 'Drone, second try.zip', work, 3.2e9, [[20, D], [7, L, { gone: true }, 'deleted']]);

  put('zip', 'Old phone.zip', house, 2.7e9, [[44, D]]);
  put('video', 'How she folds it.mov', rec, 1.62e9, [[35, L]], { body: { seed: 33 } });
  put('text', 'Bread.txt', rec, 380, [[61, L, { body: { text: 'Bread\n\n500 g flour\n350 g water\n10 g salt\n\nFold three times, half an hour apart. Overnight in the cold.' } }], [18, D, { body: { text: 'Bread\n\n500 g flour\n375 g water\n10 g salt\na spoon of honey\n\nFold four times, half an hour apart. Overnight in the cold. Very hot oven, lid on for 20 minutes.' } }]]);
  put('text', 'Plum jam.txt', rec, 260, [[58, L, { body: { text: 'Plum jam\n\n1 kg plums\n600 g sugar\nHalf a lemon\n\nLet it stand for a night before you cook it.' } }]]);
  put('text', 'Soup for ten.txt', rec, 310, [[36, D, { body: { text: 'Soup for ten\n\n3 onions, 8 carrots, a celery root\nBarley, two cups\nThe end of a ham\n\nTastes better on the second day.' } }]]);

  put('pdf', 'Statement, spring.pdf', tax, 220e3, [[33, D]], { body: { title: 'Spring', paras: ['Nothing on this page is real, and neither are the taxes.'] } });
  put('pdf', 'Statement, autumn.pdf', tax, 231e3, [[32, D]], { body: { title: 'Autumn', paras: ['Nothing on this page is real either.'] } });
  put('sheet', 'Receipts.alsheet', tax, 34e3, [[31, D], [10, L, { size: 37e3 }]], { body: { rows: [['Date', 'What', 'Sum'], ['3 Mar', 'Lamp', '42'], ['9 Mar', 'Boots', '110'], ['1 Apr', 'Paper', '8'], ['20 Apr', 'Tripod', '190']] } });
  return files;
}

const COMPUTERS = [
  { id: 'web', name: 'This browser', what: 'Files open when you need them', seen: 0 },
  { id: 'laptop', name: 'Laptop', what: 'Keeps a full copy in ~/Drive', seen: 0.3 },
  { id: 'desktop', name: 'Desktop', what: 'Keeps a full copy in ~/Drive', seen: 8 },
];

// ---- what the versions say ----------------------------------------------------------------------------

/** The version of a file that was the newest at a moment. */
function at(f, t) {
  for (let i = f.v.length - 1; i >= 0; i--) if (f.v[i].t <= t) return f.v[i];
  return null;
}

/** Where a file is, from the top, or null if it wasn't there or was deleted, itself or a folder above it. */
function pathAt(files, id, t) {
  const path = [];
  for (let next = id; next; ) {
    const f = files.get(next), v = f && at(f, t);
    if (!v || v.gone || path.length > 50) return null;
    path.unshift({ f, v });
    next = v.parent;
  }
  return path;
}

// Dates and clocks the way this browser's language writes them, as long as that is English like the rest.
const LANG = /^en/.test(navigator.language) ? navigator.language : 'en-GB';
// Making a writer of dates takes longer than drawing a file, so each stays for a minute. Somebody who travels gets the new time after that.
const writer = (how) => { let w, until = 0; return (t) => { if (Date.now() > until) { w = new Intl.DateTimeFormat(LANG, how); until = Date.now() + MINUTE; } return w.format(t); }; };
const clock = writer({ hour: 'numeric', minute: '2-digit' }), weekday = writer({ weekday: 'short' }), dayOf = writer({ day: 'numeric', month: 'long' });

const words = {
  size(b) {
    if (b < 1000) return `${b} bytes`;
    const [n, u] = b < 1e6 ? [b / 1e3, 'KB'] : b < 1e9 ? [b / 1e6, 'MB'] : [b / 1e9, 'GB'];
    return `${n < 10 ? n.toFixed(1).replace('.0', '') : Math.round(n)} ${u}`;
  },
  when(t, now = Date.now()) {
    const d = now - t, day = (x) => new Date(x).setHours(0, 0, 0, 0), days = Math.round((day(now) - day(t)) / DAY);
    if (d < MINUTE) return 'Just now';
    if (d < HOUR) return `${Math.round(d / MINUTE)} min ago`;
    if (days === 0) return `Today, ${clock(t)}`;
    if (days === 1) return `Yesterday, ${clock(t)}`;
    if (days < 7) return `${weekday(t)}, ${clock(t)}`;
    return dayOf(t);
  },
  moment(t) {
    return `${new Date(t).toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(t)}`;
  },
  count: (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`,
};
