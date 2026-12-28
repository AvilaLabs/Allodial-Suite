// How a deck looks: the themes, the layouts of each, and what an object gets from them. Nothing here touches the page.
//
// An object with a role, such as `title`, has its place, size and colour from the layout of its slide, as long as it has none of
// its own. So another theme changes the whole deck. Everything is measured in points on a slide of 960 by 540, as in PowerPoint.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides, F = S.format;
  const SLOTS = ['bg', 'ink', 'soft', 'dim', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6'], SLOT_NAMES = { bg: 'Background', ink: 'Text', soft: 'Quiet area', dim: 'Quiet text', a1: 'Colour 1', a2: 'Colour 2', a3: 'Colour 3', a4: 'Colour 4', a5: 'Colour 5', a6: 'Colour 6' };
  const colours = (...l) => Object.fromEntries(SLOTS.map((k, i) => [k, l[i]]));
  let n = 0;
  const art = (kind, box, a) => F.object({ id: 'art' + ++n, kind, box, a });
  const rect = (x, y, w, h, fill, a) => art('shape', [x, y, w, h], { form: 'rect', fill, ...a }), disc = (x, y, d, fill, a) => art('shape', [x, y, d, d], { form: 'ellipse', fill, ...a });
  const draw = (x, y, w, h, path, fill, a) => art('shape', [x, y, w, h], { form: 'path', path, fill, ...a });
  const role = (x, y, w, h, size, o = {}) => ({ box: [x, y, w, h], size, ...o });
  const layout = (kind, fill, roles, objects = []) => ({ id: kind, a: { kind, ...(fill ? { fill } : {}) }, roles, objects });
  const LAYOUTS = [['title', 'Title'], ['section', 'Section'], ['content', 'Title and text'], ['two', 'Two columns'], ['picture', 'Picture and text'], ['blank', 'Blank']];

  /** A row of hills, from the heights along the way. */
  const hills = (...y) => { let d = `M0 1000L0 ${y[0]}`; const step = 1000 / (y.length - 1); for (let i = 1; i < y.length; i++) d += `C${Math.round((i - 0.5) * step)} ${y[i - 1]} ${Math.round((i - 0.5) * step)} ${y[i]} ${Math.round(i * step)} ${y[i]}`; return d + 'L1000 1000Z'; };
  const foot = (x, w, o) => ({ number: role(x + w - 60, 502, 60, 18, 11, { align: 'right', ink: 'dim', across: 'middle', ...o }), footer: role(x, 502, w - 80, 18, 11, { ink: 'dim', across: 'middle', ...o }) });

  // ---- the themes -------------------------------------------------------------------------------------------------------

  const THEMES = {};
  const theme = (name, title, about, o) => { THEMES[name] = { name, title, about, head: 'sans', body: 'sans', ...o, layouts: Object.fromEntries(o.layouts.map((l) => [l.id, l])) }; };

  { // White, one size of air, and the title of a slide always on the same line.
    const T = { weight: 400, track: -0.022, line: 1.12 }, B = { line: 1.4, below: 8, dot: 'a1' }, f = foot(64, 832);
    theme('plain', 'Plain', 'White and quiet', {
      colours: colours('#ffffff', '#161817', '#f0f3f2', '#69706d', '#11604f', '#2f6fb0', '#b8405e', '#d9a21b', '#5f55a8', '#7d8a85'),
      palettes: [['Green', {}], ['Blue', { a1: '#1f4fa8', a2: '#11785f', soft: '#eff2f8', dim: '#676e7c' }], ['Plum', { a1: '#74308f', a2: '#2f6fb0', soft: '#f5f1f7', dim: '#716a75' }], ['Dark', { bg: '#141615', ink: '#eef1ef', soft: '#232726', dim: '#96a09c', a1: '#63c2a8', a2: '#7db3e8', a3: '#ee8ba5', a4: '#edc55a', a5: '#a9a0ea', a6: '#8b9893' }]],
      layouts: [
        layout('title', null, { title: role(64, 178, 780, 190, 62, { weight: 300, track: -0.038, line: 1.04, across: 'bottom' }), subtitle: role(64, 388, 640, 76, 22, { ink: 'dim', line: 1.35 }), ...f }),
        layout('section', 'a1', { title: role(64, 300, 780, 176, 50, { weight: 300, track: -0.034, line: 1.06, across: 'bottom', ink: 'bg' }), subtitle: role(64, 64, 560, 60, 20, { ink: 'bg~20', line: 1.35 }), ...foot(64, 832, { ink: 'bg~20' }) }),
        layout('content', null, { title: role(64, 50, 832, 48, 34, T), body: role(64, 130, 832, 346, 20, B), ...f }),
        layout('two', null, { title: role(64, 50, 832, 48, 34, T), body: role(64, 130, 392, 346, 18, B), body2: role(504, 130, 392, 346, 18, B), ...f }),
        layout('picture', null, { picture: { box: [480, 0, 480, 540] }, title: role(64, 50, 368, 92, 34, T), body: role(64, 166, 368, 310, 18, B), number: role(64, 502, 60, 18, 11, { ink: 'dim', across: 'middle' }), footer: role(128, 502, 304, 18, 11, { ink: 'dim', across: 'middle' }) }),
        layout('blank', null, { ...f }),
      ] });
  }

  { // The title stands in the margin, as in a book with notes beside the text.
    const T = { line: 1.18, track: -0.008 }, B = { line: 1.42, below: 9, dot: 'a1' }, f = { number: role(56, 502, 60, 18, 11, { ink: 'dim', across: 'middle' }), footer: role(336, 502, 568, 18, 11, { ink: 'dim', across: 'middle' }) };
    const rule = (c) => art('line', [310, 62, 0, 416], { stroke: c, thick: 0.75 });
    theme('margin', 'Margin', 'The title beside the text, like a book', {
      head: 'serif', body: 'serif',
      colours: colours('#eef1f4', '#1b2632', '#dde4eb', '#5b6977', '#274b78', '#8a3f5c', '#4a7a69', '#b8963e', '#6467a0', '#8c9bab'),
      palettes: [['Navy', {}], ['Moss', { bg: '#f0f3ee', ink: '#20291f', soft: '#dfe6da', dim: '#60705c', a1: '#3f6141' }], ['Wine', { bg: '#f4f0f2', ink: '#2c1c24', soft: '#e8dee3', dim: '#75616b', a1: '#7a2a47', a2: '#2f5a80' }], ['White', { bg: '#ffffff', ink: '#111417', soft: '#eef0f2', dim: '#666c72', a1: '#111417' }]],
      layouts: [
        layout('title', null, { title: role(336, 62, 568, 270, 58, { line: 1.08, track: -0.018 }), subtitle: role(336, 360, 480, 118, 21, { ink: 'dim', line: 1.4, across: 'bottom' }) }, [rect(0, 0, 286, 540, 'a1')]),
        layout('section', 'a1', { title: role(336, 62, 568, 270, 46, { line: 1.12, track: -0.014, ink: 'bg' }), subtitle: role(56, 66, 226, 200, 19, { ink: 'bg~20', line: 1.4 }), number: role(56, 502, 60, 18, 11, { ink: 'bg~20', across: 'middle' }), footer: role(336, 502, 568, 18, 11, { ink: 'bg~20', across: 'middle' }) }, [rule('bg~50')]),
        layout('content', null, { title: role(56, 60, 226, 400, 27, T), body: role(336, 62, 568, 416, 20, B), ...f }, [rule('a6')]),
        layout('two', null, { title: role(56, 60, 226, 400, 27, T), body: role(336, 62, 268, 416, 17, B), body2: role(636, 62, 268, 416, 17, B), ...f }, [rule('a6')]),
        layout('picture', null, { title: role(56, 60, 226, 150, 27, T), body: role(56, 226, 226, 240, 16, { ...B, line: 1.45 }), picture: { box: [310, 0, 650, 540] }, number: f.number }),
        layout('blank', null, { ...f }),
      ] });
  }

  { // Large and loud, for a big room. One flat colour with black on it.
    const T = { weight: 800, track: -0.04, line: 0.98, across: 'middle' }, B = { weight: 500, line: 1.32, below: 10, dot: 'ink' }, f = foot(44, 872, { ink: 'ink', weight: 600 }), band = rect(0, 0, 960, 128, 'a1');
    theme('poster', 'Poster', 'Heavy type that reads from the last row', {
      colours: colours('#ffffff', '#0f0f0f', '#f1f1f1', '#5c5c5c', '#ffd400', '#e5322d', '#1d4ed8', '#0f8f62', '#8e44ad', '#8c8c8c'),
      palettes: [['Yellow', {}], ['Pink', { a1: '#ff9ac6', a2: '#c2185b' }], ['Sky', { a1: '#86cdff', a3: '#0b3aa8' }], ['Mint', { a1: '#7be3b2', a4: '#0b7a52' }]],
      layouts: [
        layout('title', 'a1', { title: role(44, 36, 872, 350, 104, { weight: 850, track: -0.055, line: 0.9 }), subtitle: role(44, 424, 620, 76, 24, { weight: 600, line: 1.2, across: 'bottom' }) }),
        layout('section', 'ink', { title: role(44, 36, 872, 380, 84, { weight: 850, track: -0.052, line: 0.92, ink: 'a1' }), subtitle: role(44, 424, 620, 60, 22, { weight: 600, line: 1.2, ink: 'bg', across: 'bottom' }) }),
        layout('content', null, { title: role(44, 18, 872, 92, 42, T), body: role(44, 158, 872, 330, 24, B), ...f }, [band]),
        layout('two', null, { title: role(44, 18, 872, 92, 42, T), body: role(44, 158, 416, 330, 21, B), body2: role(500, 158, 416, 330, 21, B), ...f }, [band]),
        layout('picture', 'a1', { picture: { box: [0, 0, 560, 540] }, title: role(596, 36, 328, 200, 42, { ...T, across: 'top' }), body: role(596, 254, 328, 250, 20, { ...B, across: 'bottom' }) }),
        layout('blank', null, { ...f }),
      ] });
  }

  { // For a dark room: a moon, and hills at the lower edge.
    const T = { weight: 500, track: -0.02, line: 1.12 }, B = { line: 1.42, below: 9, dot: 'a1' }, f = foot(64, 832), low = [draw(0, 506, 960, 34, hills(560, 180, 640, 300, 760, 240, 520), 'soft')], moon = disc(872, 52, 26, 'a1');
    theme('night', 'Night', 'Dark, with a moon over the hills', {
      colours: colours('#0f1a2e', '#eef2f8', '#1b2a45', '#96a6c0', '#f3cd6b', '#7cc4e8', '#f09090', '#8fd3a8', '#b9a5ee', '#61759a'),
      palettes: [['Midnight', {}], ['Forest', { bg: '#10201b', soft: '#1c352c', dim: '#93ada2', a1: '#e9dfa0', a6: '#5d7d70' }], ['Dusk', { bg: '#251a33', soft: '#3a2a4d', dim: '#b3a2c4', a1: '#ffb59a', a6: '#7d6a92' }], ['Coal', { bg: '#151515', soft: '#262626', dim: '#a0a0a0', a1: '#ffffff', a6: '#6b6b6b' }]],
      layouts: [
        layout('title', [180, 'bg', 'soft'], { title: role(64, 72, 560, 210, 56, { weight: 500, track: -0.03, line: 1.06 }), subtitle: role(64, 300, 500, 60, 21, { ink: 'dim', line: 1.35 }) },
          [disc(684, 74, 168, 'a1'), draw(0, 366, 960, 174, hills(420, 120, 520, 260, 620, 180, 470), 'a6~60'), draw(0, 418, 960, 122, hills(200, 520, 90, 460, 160, 560, 240), 'a6~80'), draw(0, 470, 960, 70, hills(500, 150, 420, 300, 620, 220, 460), 'bg')]),
        layout('section', [180, 'bg', 'soft'], { title: role(64, 150, 640, 190, 46, { weight: 500, track: -0.028, line: 1.08, across: 'middle' }), subtitle: role(64, 356, 560, 60, 20, { ink: 'dim', line: 1.35 }), ...f }, [disc(752, 176, 128, 'a1'), disc(714, 158, 128, 'soft~55'), ...low]),
        layout('content', null, { title: role(64, 48, 780, 48, 32, T), body: role(64, 128, 832, 348, 20, B), ...f }, [moon, ...low]),
        layout('two', null, { title: role(64, 48, 780, 48, 32, T), body: role(64, 128, 392, 348, 18, B), body2: role(504, 128, 392, 348, 18, B), ...f }, [moon, ...low]),
        layout('picture', null, { picture: { box: [0, 0, 500, 540] }, title: role(544, 48, 352, 92, 32, T), body: role(544, 160, 352, 316, 18, B), number: role(836, 502, 60, 18, 11, { align: 'right', ink: 'dim', across: 'middle' }) }),
        layout('blank', null, { ...f }, low),
      ] });
  }

  { // Pieces of land seen from above, with stones at their corners.
    const T = { weight: 500, track: -0.02, line: 1.12 }, B = { line: 1.4, below: 8, dot: 'a1' }, f = foot(88, 808), edge = { stroke: 'bg', thick: 3 };
    const strip = [draw(-5, -5, 45, 550, 'M0 0L1000 0L1000 262L0 318Z', 'a1', edge), draw(-5, -5, 45, 550, 'M0 318L1000 262L1000 470L0 440Z', 'a2', edge), draw(-5, -5, 45, 550, 'M0 440L1000 470L1000 802L0 740Z', 'a3', edge), draw(-5, -5, 45, 550, 'M0 740L1000 802L1000 1000L0 1000Z', 'a4', edge)];
    const stones = (l) => l.map(([x, y]) => disc(x - 5, y - 5, 10, 'ink', { stroke: 'bg', thick: 3 }));
    theme('land', 'Land', 'Fields from above', {
      colours: colours('#f7faf5', '#1c2a21', '#e4ecde', '#5a6c5f', '#2f6b4f', '#93b56c', '#dcc566', '#6b9db5', '#b0627a', '#7a8b7f'),
      palettes: [['Summer', {}], ['Harvest', { bg: '#fbf9f0', ink: '#2c2716', soft: '#f0ead3', dim: '#6f6648', a1: '#8a7420', a2: '#d9bb4a', a3: '#a9b665', a4: '#cf9a9a' }], ['Coast', { bg: '#f4f9fb', ink: '#13262f', soft: '#dcebf1', dim: '#51707d', a1: '#1f6480', a2: '#7fb8c9', a3: '#d8cfa4', a4: '#7fa58a' }], ['Winter', { bg: '#fafbfc', ink: '#1f252b', soft: '#e6eaee', dim: '#626c76', a1: '#48586a', a2: '#9fb0c0', a3: '#cfd8e0', a4: '#7f9a9a' }]],
      layouts: [
        layout('title', null, { title: role(64, 120, 430, 220, 50, { weight: 500, track: -0.03, line: 1.06, across: 'bottom' }), subtitle: role(64, 358, 400, 90, 20, { ink: 'dim', line: 1.35 }) },
          [draw(520, -5, 446, 550, 'M120 0L560 0L500 330L60 390Z', 'a1', edge), draw(520, -5, 446, 550, 'M560 0L1000 0L1000 260L500 330Z', 'a2', edge), draw(520, -5, 446, 550, 'M60 390L500 330L580 700L0 760Z', 'a3', edge), draw(520, -5, 446, 550, 'M500 330L1000 260L1000 610L580 700Z', 'a1~70', edge), draw(520, -5, 446, 550, 'M0 760L580 700L640 1000L-40 1000Z', 'a2~70', edge), draw(520, -5, 446, 550, 'M580 700L1000 610L1000 1000L640 1000Z', 'a4', edge), ...stones([[740, 178], [546, 211], [775, 378], [520, 410]])]),
        layout('section', 'a1', { title: role(88, 170, 560, 180, 46, { weight: 500, track: -0.028, line: 1.08, across: 'middle', ink: 'bg' }), subtitle: role(88, 366, 520, 60, 20, { ink: 'bg~20', line: 1.35 }) },
          [draw(660, -5, 306, 550, 'M260 0L1000 0L1000 420L120 520Z', 'a2', { stroke: 'a1', thick: 4 }), draw(660, -5, 306, 550, 'M120 520L1000 420L1000 1000L0 1000Z', 'a3', { stroke: 'a1', thick: 4 })]),
        layout('content', null, { title: role(88, 48, 808, 48, 32, T), body: role(88, 128, 808, 348, 20, B), ...f }, strip),
        layout('two', null, { title: role(88, 48, 808, 48, 32, T), body: role(88, 128, 380, 348, 18, B), body2: role(516, 128, 380, 348, 18, B), ...f }, strip),
        layout('picture', null, { title: role(88, 48, 340, 92, 32, T), body: role(88, 160, 340, 316, 18, B), picture: { box: [472, 0, 488, 540] }, number: role(88, 502, 60, 18, 11, { ink: 'dim', across: 'middle' }) }, strip),
        layout('blank', null, { ...f }, strip),
      ] });
  }

  { // Cards on a table.
    const T = { weight: 600, track: -0.022, line: 1.1, across: 'middle' }, B = { line: 1.38, below: 8, dot: 'a1' }, f = foot(48, 864), card = (x, y, w, h, fill = 'soft', a) => art('shape', [x, y, w, h], { form: 'roundRect', adj: [Math.min(0.5, 18 / Math.min(w, h))], fill, ...a });
    theme('cards', 'Cards', 'Friendly, with the text on white cards', {
      colours: colours('#cfe3ee', '#12303f', '#ffffff', '#46636f', '#e0474c', '#1f7a8c', '#f2b134', '#5f6fc4', '#3e9b6e', '#8aa4b1'),
      palettes: [['Sky', {}], ['Lilac', { bg: '#ddd8f0', ink: '#241c40', dim: '#5f5680', a1: '#6a46c2', a6: '#a095c0' }], ['Mint', { bg: '#cdeadb', ink: '#12362a', dim: '#47695b', a1: '#d1495b', a6: '#8db5a3' }], ['Rose', { bg: '#f6d9e0', ink: '#3d1524', dim: '#7c5361', a1: '#b0305c', a6: '#c99aa9' }]],
      layouts: [
        layout('title', null, { title: role(178, 146, 604, 170, 48, { weight: 700, track: -0.032, line: 1.05, align: 'center', across: 'middle' }), subtitle: role(208, 328, 544, 62, 20, { ink: 'dim', align: 'center', line: 1.35 }) }, [card(140, 104, 680, 332, 'a3', { turn: 355 }), card(140, 104, 680, 332, 'a1', { turn: 2.5 }), card(140, 104, 680, 332)]),
        layout('section', 'a1', { title: role(120, 150, 720, 180, 50, { weight: 700, track: -0.034, line: 1.05, align: 'center', across: 'middle', ink: 'soft' }), subtitle: role(180, 340, 600, 60, 20, { ink: 'soft', align: 'center', line: 1.35 }) }),
        layout('content', null, { title: role(56, 26, 848, 60, 30, T), body: role(76, 128, 808, 336, 20, B), ...f }, [card(40, 98, 880, 394)]),
        layout('two', null, { title: role(56, 26, 848, 60, 30, T), body: role(68, 124, 374, 342, 18, B), body2: role(518, 124, 374, 342, 18, B), ...f }, [card(40, 98, 430, 394), card(490, 98, 430, 394)]),
        layout('picture', null, { title: role(56, 26, 848, 60, 30, T), picture: { box: [490, 98, 430, 394] }, body: role(68, 124, 374, 342, 18, B), ...f }, [card(40, 98, 430, 394)]),
        layout('blank', null, { ...f }),
      ] });
  }

  // ---- what an object gets from them -----------------------------------------------------------------------------------------

  const themeOf = (deck) => THEMES[deck.theme.name] || THEMES.plain;
  const palettes = new WeakMap();
  const coloursOf = (deck) => { let c = palettes.get(deck.theme); if (!c) palettes.set(deck.theme, c = { ...themeOf(deck).colours, ...deck.theme.colours }); return c; };
  const part = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mix = (a, b, t) => '#' + [0, 1, 2].map((i) => Math.round(part(a, i) * (1 - t) + part(b, i) * t).toString(16).padStart(2, '0')).join('');
  /** The colour behind a name, as #rrggbb. */
  function colour(deck, v) {
    if (!v || v[0] === '#') return v;
    const c = coloursOf(deck), [name, more] = v.split('~');
    return more ? mix(c[name], name === 'bg' ? c.ink : c.bg, more / 100) : c[name];
  }
  const light = (h) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(part(h, 0)) + 0.7152 * f(part(h, 1)) + 0.0722 * f(part(h, 2)); };
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  /** Whether the text on a colour is better in the colour of the background or of the text. */
  function inkOn(deck, fill) {
    if (!fill || fill === 'none') return 'ink';
    const c = colour(deck, Array.isArray(fill) ? fill[1] : fill);
    return contrast(c, colour(deck, 'bg')) > contrast(c, colour(deck, 'ink')) ? 'bg' : 'ink';
  }

  /** The themes are drawn for 960 by 540. For other slides everything is moved apart, and letters follow the height. */
  const fitted = new Map();
  function fitLayout(l, name, [W, H]) {
    if (W === 960 && H === 540) return l;
    const key = `${name} ${l.id} ${W} ${H}`;
    if (!fitted.has(key)) {
      const x = W / 960, y = H / 540, k = Math.min(x * 1.15, y), one = ([a, b, c, d]) => [a * x, b * y, c * x, d * y].map(F.round);
      const roles = Object.fromEntries(Object.entries(l.roles).map(([r, v]) => [r, { ...v, box: one(v.box), ...(v.size ? { size: Math.round(v.size * k * 2) / 2 } : {}) }]));
      fitted.set(key, { ...l, roles, objects: l.objects.map((o) => { const b = one(o.box); if (o.a.form === 'ellipse') { const d = Math.min(b[2], b[3]); return { ...o, box: [F.round(b[0] + (b[2] - d) / 2), F.round(b[1] + (b[3] - d) / 2), d, d] }; } return { ...o, box: b }; }) });
    }
    return fitted.get(key);
  }
  function layoutOf(deck, slide) {
    const id = typeof slide === 'string' ? slide : slide.layout, mine = deck.layouts.get(id);
    if (mine) return mine;
    const t = themeOf(deck);
    return fitLayout(t.layouts[id] || t.layouts.blank, t.name, deck.size);
  }
  /** The layouts that can be chosen, as [id, name]. A deck from PowerPoint has some of its own. */
  const layoutsOf = (deck) => [...[...deck.layouts.values()].map((l) => [l.id, l.a.name || 'Layout']), ...LAYOUTS.filter(([k]) => ![...deck.layouts.values()].some((l) => l.a.kind === k))];
  const roleOf = (deck, slide, o) => (o.a.role && layoutOf(deck, slide).roles[o.a.role]) || null;
  /** Where an object is. One with a role that the layout doesn't have still has to be somewhere. */
  function boxOf(deck, slide, o) {
    if (o.box) return o.box;
    const [W, H] = deck.size;
    return roleOf(deck, slide, o)?.box || [W * 0.1, H * 0.3, W * 0.8, H * 0.4].map(F.round);
  }
  const fillOf = (deck, slide) => slide.a.fill || layoutOf(deck, slide).a.fill || 'bg';
  /** How the text of an object looks where it doesn't say so itself. */
  function styleOf(deck, slide, o) {
    const r = roleOf(deck, slide, o), box = o.kind === 'shape', a = o.a, head = a.role === 'title', back = fillOf(deck, slide);
    const s = { size: 18, weight: 400, ink: box && a.fill && a.fill !== 'none' ? inkOn(deck, a.fill) : back === 'bg' ? 'ink' : inkOn(deck, back), align: box ? 'center' : 'left', across: box ? 'middle' : 'top', line: 1.3, track: 0, below: 0, above: 0, pad: box ? [8, 6, 8, 6] : [0, 0, 0, 0], ...r };
    const family = r?.face || (head ? deck.theme.head || themeOf(deck).head : deck.theme.body || themeOf(deck).body);
    return { ...s, face: family, dot: s.dot || s.ink, across: a.across || s.across, pad: a.pad || s.pad, fit: a.fit || (r ? 'shrink' : box ? 'shrink' : 'grow') };
  }
  /** The size of the letters of a paragraph that lies `level` deep. */
  const sizeAt = (s, level = 0) => (s.sizes ? s.sizes[Math.min(level, s.sizes.length - 1)] : level ? Math.round(s.size * (level === 1 ? 0.9 : 0.82) * 2) / 2 : s.size);
  const PROMPTS = { title: 'Title', subtitle: 'Subtitle', body: 'Text', body2: 'Text', body3: 'Text', body4: 'Text', caption: 'Caption', picture: 'Add a picture', picture2: 'Add a picture' };

  // ---- typefaces ------------------------------------------------------------------------------------------------------------------

  const STACKS = { sans: 'Inter, system-ui, sans-serif', serif: "'Iowan Old Style', 'Palatino Linotype', Palatino, Charter, Georgia, 'Times New Roman', serif", mono: "ui-monospace, 'SF Mono', 'Cascadia Mono', Menlo, Consolas, monospace" };
  // Those that nearly every computer has, and what to take where one is missing.
  const FACES = [['sans', 'Plain'], ['serif', 'Serif'], ['mono', 'Typewriter'], ['Arial', 'Arial'], ['Verdana', 'Verdana'], ['Trebuchet MS', 'Trebuchet'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times'], ['Garamond', 'Garamond'], ['Courier New', 'Courier'], ['Impact', 'Impact']];
  const LIKE = { Arial: 'Helvetica, "Liberation Sans"', Calibri: 'Carlito', Cambria: 'Caladea', Garamond: '"EB Garamond"', 'Times New Roman': 'Times, "Liberation Serif"', 'Courier New': 'Courier, "Liberation Mono"', Impact: '"Arial Narrow"' };
  const SERIF = /times|georgia|garamond|palatino|cambria|antiqua|baskerville|bodoni|didot|caslon|constantia|schoolbook|minion|charter|serif(?<!sans.?serif)|playfair|merriweather|lora|roman/i, MONO = /courier|consol|mono|menlo/i;
  /** The family of a typeface that is called by its weight, such as “Inter Medium”. */
  const family = (v) => { const f = v.replace(/ (thin|extra ?light|light|regular|book|medium|semi ?bold|demi|extra ?bold|bold|black|heavy)$/i, ''); return f === v ? '' : `"${f}", `; };
  const like = (v) => LIKE[v] || LIKE[family(v).slice(1, -3)];
  const css = (v) => STACKS[v] || `"${v}", ${family(v)}${like(v) ? like(v) + ', ' : ''}${STACKS[MONO.test(v) ? 'mono' : SERIF.test(v) ? 'serif' : 'sans']}`;
  // These have letters of the same widths as the one they stand in for, so nothing moves.
  const TWINS = new Set(['Helvetica', 'Liberation Sans', 'Carlito', 'Caladea', 'Times', 'Liberation Serif', 'Courier', 'Liberation Mono']);
  let pen; const here = new Map();
  /** Whether this computer has a typeface. If it hasn't, the letters are as wide as those of each one that is named after it. */
  function has(name) {
    if (!here.has(name)) {
      pen ||= document.createElement('canvas').getContext('2d');
      const wide = (f) => { pen.font = `72px ${f}`; return pen.measureText('mmMWliQ@& 0129 agfRy').width; };
      here.set(name, ['monospace', 'serif', 'sans-serif'].some((g) => Math.abs(wide(`"${name}", ${g}`) - wide(g)) > 0.01));
    }
    return here.get(name);
  }
  /** What is shown for a typeface that this computer doesn't have: its name, '' if that can't be known, or null if nothing looks different. */
  function standIn(v) {
    if (STACKS[v] || typeof document === 'undefined' || has(v)) return null;
    const own = family(v).slice(1, -3);
    for (const q of css(v).split(',').slice(1)) {
      const n = q.trim().replace(/['"]/g, '');
      if (/^(ui-|system-ui|serif|sans-serif|monospace)/.test(n)) return '';
      if (n === 'Inter' || has(n)) return n === own || TWINS.has(n) ? null : n;
    }
    return '';
  }

  /** How the text in a cell looks. A cell with a colour gets letters that can be read on it. */
  function cellStyle(deck, slide, o, r, c) {
    const s = styleOf(deck, slide, { ...o, a: { ...o.a, role: undefined } }), t = o.table, look = t.rows[r].looks?.[t.cols[c].id] || {}, head = t.a.head && r === 0;
    const back = look.paint;
    return { ...s, size: 16, line: 1.25, pad: [9, 6, 9, 6], fit: 'none', weight: head ? 600 : 400, ink: back ? inkOn(deck, back) : s.ink, across: look.across || 'top' };
  }

  S.cellStyle = cellStyle;
  S.themes = { THEMES, LAYOUTS, SLOTS, SLOT_NAMES, FACES, PROMPTS, themeOf, coloursOf, colour, mix, light, contrast, inkOn, layoutOf, layoutsOf, roleOf, boxOf, fillOf, styleOf, sizeAt, css, family: (v) => family(v).slice(1, -3) || v, standIn };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
