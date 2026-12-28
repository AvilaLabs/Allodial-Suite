// A small PDF made from a title and a few paragraphs, for trying things out.
'use strict';

(() => {
const { N, string, F } = Pdf;
/** `fields` are [name, label, kind], and `more` is a list of further pages, each [title, ...paragraphs]. */
function sample({ title = 'Untitled', paras = [], fields = [], more = [] } = {}) {
  const k = new Pdf.Book(Pdf.blank([595.28, 841.89]));
  k.do('', (t) => {
    const { doc } = t, font = Pdf.plainFont(doc), wide = (s, size) => { let w = 0; for (const c of Pdf.sayIn(font, s) || '') w += font.width(c.charCodeAt(0)) * size; return w; };
    const plain = t.add(font.dict), bold = t.add(t.dict([['Type', N('Font')], ['Subtype', N('Type1')], ['BaseFont', N('Helvetica-Bold')], ['Encoding', N('WinAnsiEncoding')]]));
    const list = [[title, ...paras], ...more], pages = list.map(() => Pdf.blankPage(t, 0)), places = [];
    list.forEach(([head, ...ps], i) => {
      let y = 740, s = ''; const put = (text, size, name) => { s += `BT /${name} ${size} Tf 72 ${F(y)} Td ${Pdf.write(Pdf.sayIn(font, text) ?? '')} Tj ET\n`; };
      put(head, 22, 'B'); y -= 40;
      for (const p of ps) { for (const l of Pdf.wrapText(p, (q) => wide(q, 11.5), 450)) { put(typeof l === 'string' ? l : l.t, 11.5, 'F'); y -= 17; } y -= 10; }
      if (!i) for (const [name, label, kind] of fields) { y -= 14; put(label, 11.5, 'F'); places.push([name, label, kind, y]); y -= 16; }
      t.edit(pages[i], (d) => d.set('Resources', t.dict([['Font', t.dict([['F', plain], ['B', bold]])]])).set('Contents', t.add(Pdf.stream(doc, [], s))));
    });
    Pdf.arrange(t, pages.map(() => null), pages);
    const refs = places.map(([name, label, kind, y]) => { const tick = kind === 'tick', d = t.dict([['Type', N('Annot')], ['Subtype', N('Widget')], ['FT', N(tick ? 'Btn' : 'Tx')], ['T', string(name)], ['TU', string(label)], ['F', 4], ['Rect', tick ? [240, y - 3, 254, y + 11] : [240, y - 5, 500, y + 14]], ['MK', t.dict([['BC', [0.6]]])], ['P', pages[0]], ...(tick ? [] : [['DA', '/Helv 11 Tf 0 g']])]); return t.add(d); });
    if (refs.length) { t.edit(pages[0], (d) => d.set('Annots', refs)); t.root((d) => d.set('AcroForm', t.dict([['Fields', refs], ['DA', '/Helv 11 Tf 0 g'], ['DR', t.dict([['Font', t.dict([['Helv', plain]])]])]]))); }
    if (more.length) { const top = t.add(null), items = list.map(() => t.add(null)); items.forEach((r, i) => t.set(r, t.dict([['Title', string(list[i][0])], ['Parent', top], ['Dest', [pages[i], N('XYZ'), 0, 780, 0]], ...(i ? [['Prev', items[i - 1]]] : []), ...(items[i + 1] ? [['Next', items[i + 1]]] : [])]))); t.set(top, t.dict([['Type', N('Outlines')], ['First', items[0]], ['Last', items[items.length - 1]], ['Count', items.length]])); t.root((d) => d.set('Outlines', top)); }
    for (const [i, r] of refs.entries()) if (places[i][2] === 'tick') { const f = Pdf.fields(doc).find((q) => q.ref.num === r.num); Pdf.setField(t, f, 'Off'); }
  });
  return Pdf.clean(k.doc);
}
const LEASE = {
  title: 'Lease', paras: ['This lease covers the house, the yard behind it and the shed.', 'The rent is due on the first of the month. A month’s notice is enough on either side, and the last month is settled in person.', 'Fill in your name and where the bill should go.'],
  fields: [['name', 'Your name', 'text'], ['street', 'Street and number', 'text'], ['town', 'Town', 'text'], ['pets', 'You bring a pet', 'tick'], ['shed', 'You need the key to the shed', 'tick']],
  more: [['The house', 'The house has two rooms, a kitchen and a bath. The windows were renewed, and the stove in the kitchen belongs to the house.', 'Whoever moves in reads the meters on that day and writes the numbers down.'], ['The yard and the shed', 'The yard may be planted. The shed stays dry if its door is kept shut in winter.', 'Tools that hang on the wall of the shed stay there.']],
};
Object.assign(Pdf, { sample: (o = LEASE) => sample(o) });
})();
