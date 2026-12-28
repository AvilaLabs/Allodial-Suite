// A deck from an outline: a heading is a slide, and what stands below it is on the slide. And a made-up deck to try things out with.
'use strict';
(() => {
  const S = typeof module !== 'undefined' ? require('./format.js') : Slides;
  if (typeof module !== 'undefined') { require('./edit.js'); require('../docs/convert.js'); }
  const F = S.format, X = S.edit, D = typeof module !== 'undefined' ? require('../docs/format.js') : Docs;

  const look = (a) => F.look({ bold: a.b, slant: a.i, u: a.u, s: a.s, up: a.up, link: a.link?.[0] === '#' ? undefined : a.link, face: a.code ? 'mono' : undefined });
  const para = (b) => F.para(F.newId(), F.shape({ list: b.a.list === 'check' ? 'bullet' : b.a.list, level: b.a.level }), F.docs.join(b.runs.filter((r) => !r.o).map((r) => F.run(r.t, look(r.a)))));
  const cell = (l) => { const out = l.filter((b) => b.kind === 'p').map(para); return out.length ? out : [F.para(F.newId(), F.docs.NORMAL, [])]; };
  const table = (t) => ({ id: 'table', kind: 'table', a: F.table({ head: 1, lines: 'rows' }), cols: t.cols.map((c) => ({ id: c.id, w: c.w, a: F.docs.col({}) })), rows: t.rows.map((r) => ({ id: r.id, a: F.row({}), looks: {}, cells: r.cells.map(cell) })) });
  const put = (s, role, text) => ({ ...s, objects: s.objects.map((o) => (o.a.role === role ? { ...o, text } : o)) });

  /** Markdown as slides. The first large heading is the title. Quotes become notes. */
  function outline(text, theme = 'plain') {
    const doc = D.read.markdown(text), deck = { ...F.make({}), theme: { name: theme } }, slides = [], open = (layout, b) => { s = put(X.newSlide(deck, layout), 'title', [F.para('t', F.docs.NORMAL, para(b).runs)]); body = []; tables = []; said = []; };
    let s = null, body = [], tables = [], said = [];
    const done = () => {
      if (!s) return;
      if (said.length) s = { ...s, notes: said };
      const into = s.layout === 'content' ? 'body' : 'subtitle';
      if (body.length) s = put(s, into, body); else if (tables.length) s = { ...s, objects: s.objects.filter((o) => o.a.role !== into) };
      tables.forEach((t, i) => s.objects.push(F.object({ id: F.newId(), kind: 'table', box: body.length ? [64, 300 + i * 20, 832, 160] : [64, 130 + i * 20, 832, 200], a: {}, table: t })));
      slides.push(s); s = null;
    };
    for (const b of doc.blocks) {
      const { style } = b.a || {};
      if (b.kind === 'p' && (style === 'title' || style === 'h1' || style === 'h2' || style === 'h3')) { done(); open(slides.length ? (style === 'h1' ? 'section' : 'content') : style === 'h1' || style === 'title' ? 'title' : 'content', b); continue; }
      if (!s) { if (b.kind === 'p' && !b.runs.length) continue; open('content', { a: {}, runs: [] }); }
      if (b.kind === 'table') tables.push(table(b)); else if (b.kind === 'p' && b.runs.some((r) => !r.o)) (style === 'quote' ? said : body).push(para(b));
    }
    done();
    return { ...deck, slides: slides.length ? slides : deck.slides };
  }

  const SAMPLE = `# A garden for the courtyard

What it could be, and what we need for it

## Four families, one square of gravel

- The courtyard has been empty for years, and all of us look down on it
- There is sun for six hours a day in summer
- Forty square metres are more than enough for a table and some beds

> Start with the photograph. Ask who has ever sat down there.

## What goes where

## What it costs

| What | How much | Who |
| --- | --- | --- |
| Soil, four cubic metres | 280 | Mara |
| Wood for the beds | 190 | Jonas |
| The tree | 85 | all of us |
| Table and benches, used | 150 | Emil |

> It is 705 together, or about 176 for each family.

## How we share the work

- Watering is the part that everyone forgets
    - Each family takes a week
    - Whoever goes away swaps with a neighbour
- In July and August it has to be done every evening
- Pick what is ripe, and leave some for the others

# We could start on Saturday

Somebody has to open the gate for the lorry
`;
  /** The made-up deck of the page that has Slides alone. */
  function sample() {
    const deck = outline(SAMPLE, 'land'), plan = deck.slides[2], box = (id, x, y, w, h, form, fill, text, a = {}) => F.object({ id, kind: 'shape', box: [x, y, w, h], a: { form, fill, ...a }, text: F.text(text) });
    const big = (o, pt) => X.lookAll(o, { pt });
    deck.slides[2] = { ...plan, objects: [...plan.objects.filter((o) => o.a.role === 'title'),
      big(box('beds', 88, 132, 500, 74, 'roundRect', 'a1', 'Beds along the south wall', { adj: [0.12] }), 18), big(box('table', 250, 300, 190, 110, 'ellipse', 'a3', 'A table for eight'), 16), big(box('tree', 500, 262, 88, 88, 'ellipse', 'a2', 'Tree'), 15), big(box('bikes', 88, 424, 150, 52, 'rect', 'soft', 'Bicycles', { stroke: 'dim', thick: 1, dash: 'dash' }), 15),
      F.object({ id: 'words', kind: 'text', box: [640, 132, 256, 200], a: {}, text: F.text('One tree that stays small. An apple on a weak rootstock, or a serviceberry, which needs less care.').map((p) => F.para(p.id, F.shape({ line: 1.4 }), p.runs)) }),
      F.object({ id: 'arrow', kind: 'line', box: [588, 200, 46, 90], a: { flip: 'h', stroke: 'dim', thick: 1.5, end: 'arrow', bend: 'curve', tie1: ['tree', 3] } })], steps: [{ id: 's1', a: { on: 'tree', how: 'fade' } }, { id: 's2', a: { on: 'arrow', how: 'fade', start: 'with' } }, { id: 's3', a: { on: 'words', how: 'fade', start: 'with' } }] };
    deck.slides = deck.slides.map((s, i) => ({ ...s, a: i ? { trans: 'fade' } : s.a }));
    return F.write({ ...deck, numbers: 1 });
  }

  S.outline = outline;
  S.sample = sample;
  S.imports = { ...S.imports, md: async (bytes) => F.write(outline(new TextDecoder().decode(bytes))) };
  S.exports = { ...S.exports };
})();
if (typeof module !== 'undefined') module.exports = require('./format.js');
