// Everything newer in the format, out to Word and back: larger cells, colours, equations, contents, links inside, styles, columns, pictures
// beside the text and suggested changes. And files as other programs write them.
//   node web/docs/tests/word.mjs [seed] [seconds]      OUT=folder keeps the files
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const need = createRequire(import.meta.url);
need('../review.js'); need('../convert.js'); need('../math.js');
const D = need('../docx.js'), Zip = need('../../zip.js'), F = D.format, E = D.edit, OUT = process.env.OUT;
let seed = Number(process.argv[2]) || 3, bad = 0, checks = 0;
const rnd = (n) => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0; return seed % n; }, pick = (l) => l[rnd(l.length)];
const check = (n, ok, extra) => { checks++; if (!ok && bad++ < 8) console.log('BAD ', n, extra === undefined ? '' : (typeof extra === 'function' ? extra() : typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 1800)); return ok; };
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAIAAAB1kpiRAAAAEUlEQVR4nGMQTPDHgxgGrzQATCItAX9aEX8AAAAASUVORK5CYII=', 'base64'));
const bytesOf = async (b) => new Uint8Array(await b.arrayBuffer()), out = async (d) => bytesOf(await D.exports.docx(F.write(d), 'Test')), back = async (b, own) => { const left = [], d = F.read(await D.imports.docx(b, '', { left })); if (own) check('nothing is said about a file that Docs made', !left.length, left); return d; };
/** A document without the names of its parts. What points to a paragraph says the how manieth it is. */
function bare(d) {
  const order = new Map(E.places(d).all.map((p, i) => [p.id, i])), who = (id) => { const s = d.suggestions.get(id); return s ? `${s.by} ${s.at}` : 'nobody'; };
  const a = (x) => { const o = { ...x }; for (const k of ['added', 'removed', 'changed']) if (o[k]) o[k] = who(o[k]); if (o.link?.[0] === '#') { const to = order.get(o.link.slice(1)); if (to === undefined) delete o.link; else o.link = '#' + to; } if (o.was) o.was = a(o.was); return Object.fromEntries(Object.entries(o).sort()); };
  // What a style says already is not a look of the letters.
  const less = (b, x) => { const w = { ...d.styles.normal, ...d.styles[b.a.style] }, o = { ...x }; if (o.link?.[0] === '#' && !order.has(o.link.slice(1))) delete o.link; for (const k of ['i', 'font', 'color']) if (o[k] && o[k] === w[k]) delete o[k]; return o; };
  const flat = (b) => { const o = { ...b.a }, w = d.styles[o.style || (o.list ? 'none' : 'normal')] || {}; for (const k of ['line', 'align']) if (o[k] === w[k]) delete o[k]; if (o.align === 'right' && /^[^\p{L}]*[א-ת]/u.test(F.plain(b.runs))) delete o.align; return o; };
  const p = (b) => [a(flat(b)), F.join(b.runs.map((r) => ({ ...r, a: F.look(less(b, r.a)) }))).map((r) => [r.t, a(r.a), r.o && { ...r.o, pic: r.o.pic && 1, note: undefined, ...(r.o.eq === undefined ? {} : { eq: D.math.mathml(r.o.eq) }) }])];
  const one = (b) => {
    if (b.kind === 'p') return p(b);
    if (b.kind !== 'table') return [b.kind, a(b.a)];
    const g = E.regionsOf(b)?.at, all = (b.cols.reduce((n, c) => n + c.w, 0));
    return ['table', a(b.a), b.cols.map((c) => Math.round(c.w / all * 50)), b.rows.map((r, y) => [a(r.a), r.cells.map((c, x) => (g?.[y][x] === 0 ? 0 : [g?.[y][x] || 1, { ...r.looks?.[b.cols[x].id], of: undefined }, c.map(p)]))])];
  };
  return { styles: ['normal', ...F.STYLES].map((n) => Object.entries(D.docx.styleIs(d.styles, n)).filter(([k, v]) => v && !(k === 'align' && v === 'left') && !(k === 'font' && v === 'sans')).sort()), page: d.page, header: d.header, footer: d.footer, blocks: d.blocks.map(one) };
}
const differ = (x, y) => { x = JSON.stringify(x); y = JSON.stringify(y); let i = 0; while (x[i] === y[i] && i < x.length) i++; return x === y ? null : `\n   ${x.slice(Math.max(0, i - 200), i + 200)}\n   ${y.slice(Math.max(0, i - 200), i + 200)}`; };
const EQS = ['a/b', '(-b +- sqrt(b^2 - 4a c))/(2a)', 'sum_(i=1)^n i^2', 'x_1', 'int_0^1 f(x) dx', 'lim_(x -> 0) x', '[a, b; c, d]', 'alpha + beta <= gamma', '|x|', 'sin x', 'vec(v)', 'root(3)(x)'];

const text = () => pick(['one', 'two words', 'Straße & <co>', 'here', 'שלום', '日本']);
const letters = () => F.look(pick([{}, {}, {}, { b: 1 }, { font: 'serif' }, { font: 'mono' }, { color: '#b3261e' }, { size: 18 }, { code: 1 }, { font: 'serif', i: 1, mark: '#fff3a3' }]));
const shapes = () => F.shape(pick([{}, {}, {}, { style: 'h1' }, { style: 'h2' }, { style: 'caption' }, { style: 'quote' }, { style: 'title' }, { list: 'bullet' }, { list: 'check', done: 1 }, { align: 'center' }, { line: 2 }, { line: 1 }, { level: 2 }, { style: 'caption', align: 'right' }]));
const para = () => F.para(F.newId(), shapes(), F.join(Array.from({ length: 1 + rnd(3) }, () => (rnd(6) ? F.run(text() + pick(['', ' ']), letters()) : F.run(F.OBJECT, F.PLAIN, F.thing({ eq: pick(EQS) }))))));
function random() {
  let d = F.make({ blocks: Array.from({ length: 3 + rnd(5) }, para) });
  const some = () => pick(E.places(d).all).id, topId = () => pick(d.blocks.filter(F.isPara)).id, inTable = (f) => { const t = d.blocks.find((b) => b.kind === 'table'); if (t) d = f(t, E.caret(cellOf(t))).doc || d; }, cellOf = (t) => pick(E.places(d).all.filter((p) => t.rows.some((r) => r.cells.some((c) => c.some((q) => q.id === p.id))))).id;
  if (rnd(3)) d = E.addTable(d, E.caret(topId()), 1 + rnd(4), 1 + rnd(4)).doc;
  for (let n = rnd(12); n-- > 0;) pick([
    () => { d = E.addRule(d, E.caret(topId())).doc; }, () => { d = E.addToc(d, E.caret(topId())).doc; }, () => { d = E.addBreak(d, E.caret(topId())).doc; },
    () => { const at = pick(E.places(d).all), b = E.blockAt(d, at); d = E.setPara(d, at, F.para(b.id, b.a, F.join(b.runs, [F.run('to there', F.look({ link: '#' + some() }))]))); },
    () => inTable((t, s) => E.lookCells(d, s, { fill: '#ffeecc' })), () => inTable((t, s) => E.lookCells(d, s, { across: pick(['middle', 'bottom']) })), () => inTable((t, s) => E.setTable(d, s, { head: 1 })), () => inTable((t, s) => E.setTable(d, s, { lines: pick(['rows', 'none', 'bands']) })),
    () => inTable((t, s) => E.joinCells(d, { a: s.a, h: { id: cellOf(t), at: 0 } })), () => inTable((t, s) => E.type(d, s, text())), () => inTable((t, s) => E.joinCells(d, { a: s.a, h: { id: cellOf(t), at: 0 } })),
    () => { d = E.addPic(d, E.caret(topId()), { type: 'image/png', bytes: PNG, w: 100, h: 60, alt: 'A' }).doc; const at = E.places(d).all.find((p) => E.blockAt(d, p).runs.some((r) => r.o?.pic)), b = E.blockAt(d, at); d = E.setPara(d, at, F.para(b.id, b.a, b.runs.map((r) => (r.o?.pic ? F.run(F.OBJECT, r.a, F.thing({ ...r.o, side: pick(['left', 'right', undefined]), crop: pick([undefined, [0.1, 0, 0.25, 0]]) })) : r)))); },
    () => { d = E.setStyles(d, pick(['h1', 'normal', 'quote', 'caption', 'code', 'h4', 'title']), pick([{ size: 17 }, { font: 'serif' }, { color: '#11604f' }, { b: 1 }, { i: 1 }, { line: 2 }, { align: 'center' }, { above: 30, below: 2 }])); },
    () => { d = { ...d, page: F.page({ ...d.page, columns: 2 + rnd(2) }) }; }, () => { d = { ...d, header: ['{title}', '', '{date}'] }; },
  ])();
  return F.read(F.write(d));
}
let docs = 0;
const long = (Number(process.argv[3]) || 20) * 1000, t0 = performance.now();
for (; performance.now() - t0 < long / 2; docs++) {
  const d = random(), e = await back(await out(d), true), no = differ(bare(d), bare(e));
  if (!check(`document ${docs}`, !no, no || '') && OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/bad${docs}.docx`, await out(d)); }
}
// Suggested changes: taking all and refusing all have to give the same as here.
const see = (d) => d.blocks.map((b) => (b.kind === 'table' ? 'table' + JSON.stringify([b.a, b.rows.map((r) => r.a)]) : b.kind === 'p' ? `${b.a.added ? '+' : ''}${b.a.removed ? '-' : ''}${b.runs.map((r) => (r.a.added ? `{+${r.t}}` : r.a.removed ? `{-${r.t}}` : r.t)).join('')}` : b.kind)).join('|');
let edits = 0;
for (; performance.now() - t0 < long; edits++) {
  const from = random(); let s = { doc: from, sel: E.start(from) };
  for (let n = 0, many = 1 + rnd(7); n < many; n++) {
    const d = s.doc, all = E.places(d).all, spot = () => { const p = pick(all); return { id: p.id, at: rnd(F.length(E.blockAt(d, p).runs) + 1) }; }, one = spot(), at = { a: one, h: one }, near = { a: one, h: { id: one.id, at: Math.min(F.length(E.get(d, one.id).runs), one.at + rnd(6)) } };
    const next = pick([() => E.type(d, at, 'new'), () => E.type(d, near, 'new'), () => E.remove(d, near), () => E.split(d, at), () => E.erase(d, at, -1), () => E.letters(d, near, () => ({ b: 1 })), () => E.setStyle(d, at, pick(['h2', undefined])), () => (E.tableAt(d, one.id) ? pick([E.addRow, E.dropRow])(d, at, 1) : E.type(d, at, 'x')), () => (E.tableAt(d, one.id) ? E.type(d, at, 'x') : E.addRule(d, at))])();
    s = D.review.suggest(d, next, { by: pick(['Mara', 'Emil']), sel: s.sel });
  }
  const d = s.doc, e = await back(await out(d), true);
  // A paragraph that was divided around a table has no end before it that Word could take away.
  if (d.blocks.some((b, i) => (b.a?.added || b.a?.removed) && F.isPara(b) && i && !/^(p|rule)$/.test(d.blocks[i - 1].kind) && b.runs.some((r) => !r.a.added && !r.a.removed))) continue;
  // Ids and empty lines around tables aside, it is what the text says that counts.
  const joined = d.blocks.some((b) => F.isPara(b) && (b.a.added || b.a.removed)); // which of two styles stays is up to Word
  const said = (x, yes) => JSON.stringify(E.settleAll(x, () => true, yes).blocks.map((b) => (b.kind === 'p' ? [joined || b.a.style, b.runs.map((r) => (r.o ? 'o' : r.t)).join(''), b.runs.filter((r) => r.a.b && !r.o).map((r) => r.t).join('')] : b.kind === 'table' ? b.rows.map((r) => r.cells.map((c) => c.map((p) => F.plain(p.runs)))) : b.kind)));
  for (const yes of [true, false]) check(`suggestions ${edits}, all ${yes ? 'taken over' : 'refused'}`, said(d, yes) === said(e, yes), () => `\n   ${said(d, yes)}\n   ${said(e, yes)}${process.env.WHY ? `\n${see(d)}\n${see(e)}` : ''}`);
  const people = (x) => [...new Set(E.edits(x).map((q) => q.by))].sort().join();
  check('by the same people', people(d) === people(e) || E.edits(d).length > E.edits(e).length, () => people(d) + ' / ' + people(e) + see(d));
}
console.log(`${docs} documents and ${edits} with suggestions through Word`);

// ---- as other programs write them -------------------------------------------------------------------------------------
{
  const NS = 'xmlns:w="w" xmlns:m="m" xmlns:a="a" xmlns:r="r"', doc = async (body, more = {}) => back(await bytesOf(await Zip.zip([{ name: 'word/document.xml', data: `<w:document ${NS}><w:body>${body}</w:body></w:document>` }, ...Object.entries(more).map(([name, data]) => ({ name, data }))], { pack: true })));
  const p = (t, pp = '') => `<w:p>${pp ? `<w:pPr>${pp}</w:pPr>` : ''}<w:r><w:t>${t}</w:t></w:r></w:p>`, rels = (...l) => ({ 'word/_rels/document.xml.rels': `<Relationships>${l.map((x, i) => `<Relationship Id="r${i}" Type="x/${x}" Target="${x === 'theme' ? 'theme/theme1' : x}.xml"/>`).join('')}</Relationships>` }), words = (d) => d.blocks.map((b) => (b.kind === 'p' ? F.plain(b.runs) : b.kind)).join('|');
  const styles = `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="360" w:after="80"/></w:pPr><w:rPr><w:rFonts w:asciiTheme="majorHAnsi"/><w:color w:val="0F4761"/><w:sz w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Body"><w:name w:val="My text"/><w:basedOn w:val="Normal"/><w:rPr><w:i/></w:rPr></w:style><w:style w:type="table" w:styleId="G4"><w:name w:val="Grid Table 4"/><w:tblPr><w:tblBorders><w:top w:val="single"/><w:insideH w:val="single"/></w:tblBorders></w:tblPr><w:tblStylePr w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:fill="156082"/></w:tcPr></w:tblStylePr></w:style></w:styles>`;
  const theme = '<a:theme xmlns:a="a"><a:majorFont><a:latin typeface="Aptos Display"/></a:majorFont><a:minorFont><a:latin typeface="Times New Roman"/></a:minorFont></a:theme>';
  const d = await doc(p('Top', '<w:pStyle w:val="Heading1"/>') + p('Text') + p('Leaning', '<w:pStyle w:val="Body"/>'), { ...rels('styles', 'theme'), 'word/styles.xml': styles, 'word/theme/theme1.xml': theme });
  check('its styles come along', JSON.stringify(d.styles) === JSON.stringify(F.readStyles({ normal: { font: 'serif', size: 12, line: 1.3, below: 8 }, h1: { font: 'sans', color: '#0f4761', above: 18, below: 4 , line: d.styles.h1?.line } })), d.styles);
  check('and a style without a name here stays on the letters', d.blocks[2].runs[0].a.i === 1 && !d.blocks[1].runs[0].a.i && d.blocks.every((b) => b.runs.every((r) => !r.a.size && !r.a.color && !r.a.font)), d.blocks.map((b) => b.runs));
  const t = await doc(`<w:tbl><w:tblPr><w:tblStyle w:val="G4"/><w:tblLook w:val="04A0"/></w:tblPr><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p('Head')}</w:tc><w:tc>${p('C')}</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${p('a')}</w:tc><w:tc>${p('b')}</w:tc><w:tc>${p('c')}</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>${p('')}</w:tc><w:tc>${p('d')}</w:tc><w:tc>${p('e')}</w:tc></w:tr></w:tbl>`, { ...rels('styles'), 'word/styles.xml': styles }), b = t.blocks[0], g = E.regionsOf(b)?.at;
  check('a table of Word', b.a.head === 1 && b.a.lines === 'rows' && g[0][0].across === 2 && g[1][0].down === 2 && b.rows[0].looks[b.cols[0].id].fill === '#156082' && b.rows[0].cells[0][0].runs[0].a.color === '#ffffff' && !b.rows[0].cells[0][0].runs[0].a.b, [b.a, g, b.rows[0]]);
  const f = (k) => `<w:r><w:fldChar w:fldCharType="${k}"/></w:r>`, say = (s) => `<w:r><w:instrText>${s}</w:instrText></w:r>`;
  const c = await doc(`<w:sdt><w:sdtContent>${p('Contents')}<w:p>${f('begin')}${say(' TOC \\o "1-2" \\h ')}${f('separate')}<w:hyperlink w:anchor="_Toc1"><w:r><w:t>One</w:t></w:r>${f('begin')}${say(' PAGEREF _Toc1 \\h ')}${f('separate')}<w:r><w:t>1</w:t></w:r>${f('end')}</w:hyperlink></w:p>${p('Two 2')}<w:p>${f('end')}</w:p></w:sdtContent></w:sdt><w:p><w:bookmarkStart w:id="1" w:name="_Toc1"/><w:r><w:t>One</w:t></w:r></w:p><w:p><w:r><w:t>See </w:t></w:r>${f('begin')}${say(' REF _Toc1 \\h ')}${f('separate')}<w:r><w:t>One</w:t></w:r>${f('end')}</w:p>`);
  check('contents that Word made', words(c) === 'Contents|toc|One|See One' && c.blocks[1].a.levels === 2, [words(c), c.blocks[1]]); check('and what points to a part', c.blocks[3].runs[1]?.a.link === '#' + c.blocks[2].id, c.blocks[3]);
  const by = 'w:author="Mara" w:date="2026-01-02T03:04:00Z"', e = await doc(`<w:p><w:pPr><w:rPr><w:ins ${by}/></w:rPr></w:pPr><w:r><w:t>First</w:t></w:r></w:p><w:p><w:pPr><w:rPr><w:ins ${by}/></w:rPr></w:pPr><w:ins ${by}><w:r><w:t>Second</w:t></w:r></w:ins></w:p><w:p><w:ins ${by}><w:r><w:t>Third</w:t></w:r></w:ins></w:p>${p('Last')}<w:p><w:r><w:rPr><w:b/><w:rPrChange ${by}><w:rPr/></w:rPrChange></w:rPr><w:t>bold</w:t></w:r></w:p>`);
  const settled = (yes) => { const x = E.settleAll(e, () => true, yes); return x.blocks.map((q) => q.runs.map((r) => r.t + (r.a.b ? '*' : '')).join('')).join('|'); };
  check('changes that Word kept', settled(true) === 'First|Second|Third|Last|bold*' && settled(false) === 'First|Last|bold', [settled(true), settled(false)]);
  const m = await doc(`<w:p><m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></w:p><w:p><w:pPr><w:pBdr><w:bottom w:val="single"/></w:pBdr></w:pPr></w:p>${p('End')}`);
  check('an equation and a line', m.blocks[0].runs[0].o.eq === '\\frac{a}{b}' && m.blocks[1].kind === 'rule', m.blocks);
}
console.log(`${bad} bad of ${checks} checks`);
process.exit(bad ? 1 : 0);
