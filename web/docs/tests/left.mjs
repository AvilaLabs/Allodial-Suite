// What is said about a Word file that has more than Docs does, and that nothing is said about one that hasn't.
//   node web/docs/tests/left.mjs
import { createRequire } from 'node:module';
const need = createRequire(import.meta.url);
need('../review.js'); need('../convert.js'); need('../math.js');
const D = need('../docx.js'), Zip = need('../../zip.js'), F = D.format, E = D.edit;
let bad = 0, checks = 0;
const check = (n, ok, extra) => { checks++; if (!ok) { bad++; console.log('BAD ', n, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)); } };
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAIAAAB1kpiRAAAAEUlEQVR4nGMQTPDHgxgGrzQATCItAX9aEX8AAAAASUVORK5CYII=', 'base64'));
const NS = 'xmlns:w="w" xmlns:r="r" xmlns:wp="wp" xmlns:a="a" xmlns:c="c" xmlns:dgm="d" xmlns:v="v" xmlns:o="o" xmlns:wps="s" xmlns:mc="m" xmlns:pic="p"', T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
/** A Word file. `parts` are { type, name, xml } beside the text, and links are { id, to }. */
async function word(body, { styles = '', numbering = '', parts = [], links = [], files = [], sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/></w:sectPr>', settings = '' } = {}) {
  const rels = (l) => `<Relationships>${l.join('')}</Relationships>`, rel = (id, type, to, out) => `<Relationship Id="${id}" Type="${T}${type}" Target="${to}"${out ? ' TargetMode="External"' : ''}/>`;
  const b = await Zip.zip([{ name: '_rels/.rels', data: rels([rel('r1', 'officeDocument', 'word/document.xml')]) },
    { name: 'word/document.xml', data: `<w:document ${NS}><w:body>${body}${sect}</w:body></w:document>` },
    { name: 'word/_rels/document.xml.rels', data: rels([rel('s', 'styles', 'styles.xml'), rel('n', 'numbering', 'numbering.xml'), rel('se', 'settings', 'settings.xml'), rel('pic', 'image', 'media/a.png'), rel('emf', 'image', 'media/a.emf'), ...links.map((l) => rel(l.id, 'hyperlink', l.to, true)), ...parts.map((p) => rel(p.name, p.type, p.name + '.xml'))]) },
    { name: 'word/styles.xml', data: `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="H2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/></w:style>${styles}</w:styles>` },
    { name: 'word/numbering.xml', data: `<w:numbering ${NS}>${numbering}</w:numbering>` }, { name: 'word/settings.xml', data: `<w:settings ${NS}>${settings}</w:settings>` },
    { name: 'word/media/a.png', data: PNG }, { name: 'word/media/a.emf', data: new Uint8Array(60) }, ...files,
    ...parts.map((p) => ({ name: `word/${p.name}.xml`, data: p.xml })), ...parts.map((p) => ({ name: `word/_rels/${p.name}.xml.rels`, data: rels([rel('pic', 'image', 'media/a.png')]) }))]);
  return new Uint8Array(await b.arrayBuffer());
}
const p = (t, pp = '', rp = '') => `<w:p>${pp && `<w:pPr>${pp}</w:pPr>`}<w:r>${rp && `<w:rPr>${rp}</w:rPr>`}<w:t xml:space="preserve">${t}</w:t></w:r></w:p>`, r = (x) => `<w:p><w:r>${x}</w:r></w:p>`;
const drawing = (x, how = 'inline', more = '') => `<w:drawing><wp:${how}><wp:extent cx="952500" cy="952500"/>${more}<wp:docPr id="1" name="x"/><a:graphic><a:graphicData>${x}</a:graphicData></a:graphic></wp:${how}></w:drawing>`;
const pic = '<pic:pic><a:blip r:embed="pic"/></pic:pic>', box = (t) => drawing(`<wps:txbx><w:txbxContent>${p(t)}</w:txbxContent></wps:txbx>`), chart = drawing('<c:chart r:id="q"/>');
const open = async (...a) => { const left = [], b = await word(...a), d = F.read(await D.imports.docx(b, 'x', { left })); return { left, d, text: E.places(d).all.map((q) => F.plain(E.get(d, q.id).runs)).join('|') }; };
const says = async (name, want, ...a) => { const o = await open(...a); check(name, JSON.stringify(o.left) === JSON.stringify(want), o.left); return o; };

// An ordinary file says nothing.
const LIST = (a, more = '') => `<w:abstractNum w:abstractNumId="1">${a.map(([how, text], i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${how}"/><w:lvlText w:val="${text}"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>`).join('')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>${more}`, li = (i = 0) => `<w:numPr><w:ilvl w:val="${i}"/><w:numId w:val="1"/></w:numPr>`;
await says('an ordinary file', [], p('A title', '<w:pStyle w:val="H1"/>') + p('Text') + p('bold', '', '<w:b/><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>') + p('one', li()) + p('a', li(1)) + r(drawing(pic)) + '<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>' + `<w:tbl><w:tr><w:tc>${p('cell')}</w:tc></w:tr></w:tbl>` + `<w:p><w:hyperlink r:id="l"><w:r><w:t>link</w:t></w:r></w:hyperlink></w:p>`, { numbering: LIST([['decimal', '%1.'], ['lowerLetter', '%2.']]), links: [{ id: 'l', to: 'https://example.org/' }] });
await says('an empty file', [], '<w:p/>');
check('without the list nothing is different', (await D.imports.docx(await word(r(chart) + p('x')), 'x')) instanceof Uint8Array);

// What isn't there any more, counted.
await says('charts, diagrams and drawings', ['2 charts', '1 diagram', '1 drawing'], r(chart) + r(chart) + r(drawing('<dgm:relIds r:dm="1"/>')) + r(drawing('<wps:wsp/>')));
await says('a shape for old and new programs counts once', ['1 drawing'], r(`<mc:AlternateContent><mc:Choice>${drawing('<wps:wsp/>')}</mc:Choice><mc:Fallback><w:pict><v:shape/></w:pict></mc:Fallback></mc:AlternateContent>`));
await says('a picture that can’t be shown', ['1 picture'], r(drawing('<a:blip r:embed="emf"/>')));
await says('files inside and old equations', ['1 equation of an old kind', '1 file inside the document'], r('<w:object><v:shape><v:imagedata r:id="emf"/></v:shape><o:OLEObject ProgID="Equation.3"/></w:object>') + r('<w:object><v:shape><v:imagedata r:id="emf"/></v:shape><o:OLEObject ProgID="Excel.Sheet.12"/></w:object>'));
await says('hidden text, a link to a file and macros', ['hidden text', '1 link to a file or program', 'macros'], p('secret', '', '<w:vanish/>') + '<w:p><w:hyperlink r:id="l"><w:r><w:t>link</w:t></w:r></w:hyperlink></w:p>', { links: [{ id: 'l', to: 'file:///C:/a.xls' }], files: [{ name: 'word/vbaProject.bin', data: 'x' }] });
let o = await says('text boxes and tables in tables', ['a table inside a table, now as text', '1 text box, now between the paragraphs'], r(box('in the box')) + `<w:tbl><w:tr><w:tc><w:tbl><w:tr><w:tc>${p('deep')}</w:tc></w:tr></w:tbl>${p('')}</w:tc></w:tr></w:tbl>`);
check('their text is there', o.text.includes('in the box') && o.text.includes('deep'), o.text);
await says('a picture over the text', ['1 picture over or behind the text, now in it'], r(drawing(pic, 'anchor', '<wp:wrapNone/>')));

// Things that are read properly now.
o = await says('signs of Wingdings and Symbol', ['1 sign of a special typeface'], r('<w:sym w:font="Wingdings" w:char="F0FC"/><w:sym w:font="Symbol" w:char="F061"/><w:sym w:font="Wingdings" w:char="F001"/>') + p('\uf0e0', '', '<w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/>'));
check('the signs are there', o.text === '✓α|→', o.text);
o = await says('boxes and menus of a form', [], '<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox><w:default w:val="1"/></w:checkBox></w:ffData></w:fldChar></w:r><w:r><w:instrText>FORMCHECKBOX</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> yes </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:result w:val="1"/><w:listEntry w:val="red"/><w:listEntry w:val="blue"/></w:ddList></w:ffData></w:fldChar></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>');
check('they show what was chosen', o.text === '☒ yes blue', o.text);
const HEADS = LIST([['upperRoman', '%1.'], ['decimal', '%1.%2']]).replace('<w:lvl w:ilvl="1"><w:start w:val="1"/>', '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:isLgl/>'), h = (t, i) => p(t, `<w:pStyle w:val="H${i + 1}"/>${li(i)}`);
o = await says('numbers of headings', ['the counting of headings, now plain numbers'], h('One', 0) + h('A', 1) + h('B', 1) + h('Two', 0) + h('C', 1) + `<w:p><w:pPr><w:pStyle w:val="H2"/>${li(1)}</w:pPr><w:del w:author="M" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>D</w:delText></w:r></w:del></w:p>`, { numbering: HEADS });
check('they are in the text', o.text === 'I. One|1.1 A|1.2 B|II. Two|2.1 C|2.2 D', o.text);
check('the number goes with a heading that was taken out', E.places(o.d).all.map((q) => E.get(o.d, q.id)).pop().runs.every((x) => x.a.removed));
o = await says('lists like those of a contract', ['list numbers like “1.1”'], p('One', li()) + p('A', li(1)) + p('B', li(1)), { numbering: LIST([['decimal', '%1.'], ['decimal', '%1.%2']]) });

// Parts with other pages.
const part = (wide, more = '', type = '') => `<w:sectPr>${more}${type && `<w:type w:val="${type}"/>`}<w:pgSz w:w="${wide ? 16838 : 11906}" w:h="${wide ? 11906 : 16838}"/></w:sectPr>`, end = (s) => `<w:p><w:pPr>${s}</w:pPr></w:p>`, LOT = Array.from({ length: 12 }, () => p('A long text that takes a lot of room.')).join('');
o = await says('a landscape page at the end', ['landscape pages'], LOT + end(part(0)) + p('wide'), { sect: part(1) }); check('the document stays upright', !o.d.page.wide, o.d.page);
o = await says('an upright page before landscape ones', ['upright pages'], p('cover') + end(part(0)) + LOT, { sect: part(1) }); check('the document is landscape', o.d.page.wide === 1);
o = await says('columns in the middle', ['columns in some parts'], LOT + end(part(0)) + p('two') + end(part(0, '<w:cols w:num="2"/>', 'continuous')) + LOT, { sect: part(0, '', 'continuous') }); check('no page ends where none did', !o.d.blocks.some((b) => b.kind === 'break'), o.d.blocks.map((b) => b.kind));
await says('a page of its own size', ['the size of the pages'], p('x'), { sect: '<w:sectPr><w:pgSz w:w="8391" w:h="11906"/></w:sectPr>' });

// Headers.
const head = (name, x) => ({ type: 'header', name, xml: `<w:hdr ${NS}>${x}</w:hdr>` }), ref = (id, type = 'default') => `<w:headerReference w:type="${type}" r:id="${id}"/>`, one = (x) => part(0, x);
o = await says('a header', [], p('x'), { parts: [head('h1', p('Report'))], sect: one(ref('h1')) }); check('it is there', o.d.header.join('') === 'Report');
o = await says('a header from the part before', [], LOT + end(one(ref('h1'))) + p('x'), { parts: [head('h1', p('Report'))], sect: part(0) }); check('it is there too', o.d.header.join('') === 'Report', o.d.header);
o = await says('a cover without one', [], p('cover') + end(part(0)) + LOT, { parts: [head('h1', p('Report'))], sect: one(ref('h1')) }); check('the first page has none', o.d.first === 1 && o.d.header.join('') === 'Report');
await says('a letterhead', ['the picture at the top of the pages', 'the other header or footer of the first page', 'the watermark'], p('x'), { parts: [head('h1', r(drawing(pic)) + r('<w:pict><v:shape id="PowerPlusWaterMarkObject"><v:textpath string="DRAFT"/></v:shape></w:pict>')), head('h2', p('First'))], sect: one(ref('h1') + ref('h2', 'first') + '<w:titlePg/>') });
await says('left pages and other parts', ['the other headers or footers of left pages', 'the other headers or footers of some parts'], LOT + end(one(ref('h1') + ref('h3', 'even'))) + p('x'), { parts: [head('h1', p('Right')), head('h2', p('Other')), head('h3', p('Left'))], sect: one(ref('h2')), settings: '<w:evenAndOddHeaders/>' });

// Looks.
await says('looks of paragraphs', ['1 line with tab stops', 'indents of first lines', 'capitals and small capitals, now ordinary letters', 'lines or colour around paragraphs'], p('x', '<w:ind w:firstLine="400"/>') + p('caps', '', '<w:caps/>') + p('framed', '<w:pBdr><w:top w:val="single"/></w:pBdr>') + '<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>');
const f = (t, n) => p(t, '', `<w:rFonts w:ascii="${n}" w:hAnsi="${n}"/>`);
await says('a typeface', ['the typeface Garamond, shown as another with serifs'], f('text', 'Garamond'));
await says('a plain typeface', ['the typeface Futura, shown as Inter'], f('text', 'Futura'));
await says('two typefaces', ['the typefaces Futura and Garamond, shown as others'], f('text', 'Garamond') + f('longer text', 'Futura'));
await says('a typeface that no letter has', [], f(' ', 'Garamond'));
o = await open(r(chart) + r(drawing('<dgm:relIds/>')) + r(drawing('<wps:wsp/>')) + r(drawing('<a:blip r:embed="emf"/>')) + r('<w:object><o:OLEObject ProgID="X"/></w:object>') + r('<w:sym w:font="Wingdings" w:char="F001"/>') + p('h', '', '<w:vanish/>') + r(box('b')) + r(drawing(pic, 'anchor', '<wp:wrapNone/>')) + p('x', '<w:ind w:firstLine="400"/>') + p('caps', '', '<w:caps/>') + p('framed', '<w:pBdr><w:top w:val="single"/></w:pBdr>') + f('text', 'Futura') + p('x', '<w:framePr w:dropCap="drop"/>'), { files: [{ name: 'word/vbaProject.bin', data: 'x' }] });
check('never more than twelve', o.left.length === 12 && o.left[0] === '1 picture' && o.left[11] === '4 smaller things', o.left);

// Hostile things.
await says('a name with signs in it', ['the typeface <img src=x>, shown as Inter'], f('text', '&lt;img src=x&gt;'));
o = await open(p('x', li()) + h('y', 0), { numbering: LIST([['upperRoman', '%1%9%2']]) }); check('strange numbers', o.text === 'x|II y', [o.text, o.left]);
o = await open(p('One', `<w:pStyle w:val="H1"/>${li()}`), { numbering: LIST([['lowerLetter', '%1']]).replace('w:start w:val="1"', 'w:start w:val="999999999"') }); check('huge numbers', o.text.length < 20, o.text);
await says('parts without anything', [], p('x') + end('<w:sectPr/>') + p('y'), { sect: '<w:sectPr/>' });
await says('no page at all', [], p('x'), { sect: '' });
console.log(`${bad} bad of ${checks} checks`);
process.exit(bad ? 1 : 0);
