// Out to Word, Markdown and so on, and back in. Also what damaged and hostile files do.
//   node web/docs/tests/convert.mjs [seed]      OUT=folder keeps the .docx files that were made
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
require('../review.js'); require('../edit.js'); require('../convert.js');
const D = require('../docx.js'), Zip = require('../../zip.js'), F = D.format, E = D.edit;
const seed = +process.argv[2] || 1, OUT = process.env.OUT;
let state = seed * 2654435761 >>> 0, bad = 0, n = 0;
const rnd = (k) => { state = Math.imul(state ^ state >>> 15, 1 | state) + 0x6d2b79f5 >>> 0; return ((state ^ state >>> 14) >>> 0) % k; }, pick = (l) => l[rnd(l.length)];
const check = (name, ok, extra = '') => { n++; if (!ok) { bad++; if (bad < 12) console.log('BAD', name, String(extra).slice(0, 700)); } };
const bytesOf = async (b) => new Uint8Array(await b.arrayBuffer());
/** A document without its ids, as text to compare. */
function bare(doc, { drop = [] } = {}) {
  const notes = E.noteOrder(doc), com = [...doc.comments.values()].sort((x, y) => (x.text + x.quote < y.text + y.quote ? -1 : 1)).map((c) => c.id), sug = [], pics = new Map();
  const words = (l) => F.join(l.map((r) => F.run(r.t, F.look(Object.fromEntries(Object.entries(r.a).filter(([k]) => !drop.includes(k)))), r.o))).map((r) => { const a = { ...r.a }; if (a.comments) a.comments = a.comments.map((c) => com.indexOf(c)).sort(); for (const k of ['added', 'removed']) if (a[k]) { if (!sug.includes(a[k])) sug.push(a[k]); a[k] = sug.indexOf(a[k]); } const o = r.o && (r.o.note ? { note: notes.indexOf(r.o.note) } : { pic: doc.pics.get(r.o.pic)?.bytes.length, w: Math.round(r.o.w), h: Math.round(r.o.h), alt: r.o.alt || '' }); return [r.t, a, o]; });
  const one = (b) => (b.kind === 'p' ? [Object.fromEntries(Object.entries(b.a).filter(([k]) => !drop.includes(k))), words(b.runs)] : b.kind === 'break' ? 'break' : ['table', b.rows.map((r) => r.cells.map((c) => c.map(one)))]);
  return { blocks: doc.blocks.map(one), notes: notes.map((k) => doc.notes.get(k)?.map(one)), comments: com.map((k) => doc.comments.get(k)).map((c) => [c.by, c.text, c.done || 0, c.replies.map((r) => [r.by, r.text])]), page: doc.page, header: doc.header, footer: doc.footer, first: doc.first || 0 };
}
const same = (name, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); let i = 0; while (x[i] === y[i] && i < x.length) i++; check(name, x === y, `at ${i}\n   ${x.slice(Math.max(0, i - 160), i + 160)}\n   ${y.slice(Math.max(0, i - 160), i + 160)}`); };
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAIAAAB1kpiRAAAAEUlEQVR4nGMQTPDHgxgGrzQATCItAX9aEX8AAAAASUVORK5CYII=', 'base64'));

// ---- random documents, there and back ----
const WORDS = ['one', 'two', 'Straße', '日本語', 'a & b', '<tag>', '"quoted"', 'x*y*z', '_under_', 'C:\\dir', '[box]', '#5', '1. not', '- dash', '`tick`', 'it’s', '100 %', '😀', '~~', 'a|b', '&amp;', 'http://x.org/a_b_c', '!', '>', '+'];
const para = (deep) => {
  const a = deep ? {} : pick([{}, {}, {}, { style: 'h1' }, { style: 'h2' }, { style: 'h3' }, { style: 'quote' }, { style: 'code' }, { list: 'bullet' }, { list: 'number' }, { list: 'check' }, { list: 'check', done: 1 }, { list: 'number', level: 1 }, { list: 'bullet', level: 2 }, { align: 'center' }, { align: 'justify' }]);
  const runs = [], code = a.style === 'code';
  for (let i = rnd(5) + (code ? 1 : 0); i-- > 0;) {
    const l = code ? {} : pick([{}, {}, {}, { b: 1 }, { i: 1 }, { b: 1, i: 1 }, { s: 1 }, { u: 1 }, { code: 1 }, { link: 'https://example.org/x?a=1&b=(2)' }, { up: 'super' }, { link: 'https://e.org/', b: 1 }]);
    runs.push(F.run(`${pick(WORDS)}${rnd(3) ? ' ' : ''}${rnd(2) ? pick(WORDS) : ''}`, F.look(l)));
  }
  return F.para(F.newId(), F.shape(a), F.join(runs));
};
const top = (doc) => doc.blocks.find((b) => b.kind === 'p').id;
function random({ word } = {}) {
  let doc = F.make({ blocks: Array.from({ length: 1 + rnd(12) }, () => para()) });
  if (rnd(2)) doc = E.addTable(doc, E.caret(doc.blocks[0].id), 1 + rnd(3), 1 + rnd(3)).doc;
  if (word) {
    if (rnd(2)) doc = { ...doc, page: { size: pick(['a4', 'letter']), ...(rnd(2) ? { wide: 1 } : {}), margins: [20, 25, 30, 15] }, header: ['Left & <right>', '', pick(['', 'Draft'])], footer: ['', 'Page {page} of {pages}', ''], first: rnd(2) ? 1 : undefined };
    const all = E.places(doc).all, at = pick(all);
    if (!at.story && rnd(2)) { doc = E.addNote(doc, E.caret(at.id)).doc; doc = E.type(doc, E.caret(E.places(doc).all.find((p) => p.story).id), 'The note & more').doc; }
    const b = pick(E.places(doc).all.filter((p) => !p.story)), len = F.length(E.blockAt(doc, b).runs);
    if (len > 3) { const c = E.addComment(doc, { a: { id: b.id, at: 1 }, h: { id: b.id, at: len - 1 } }, 'A comment\nwith two lines', 'Mara'); doc = E.setComment(c.doc, c.id, rnd(2) ? { replies: [{ id: F.newId(), by: 'Emil', at: 1e12, text: 'An answer' }] } : { done: 1 }); }
    if (rnd(2)) doc = E.addPic(doc, E.caret(top(doc)), { type: 'image/png', bytes: PNG, w: 40, h: 24, alt: 'A "small" one' }).doc;
    if (rnd(3) === 0) doc = E.addBreak(doc, E.caret(top(doc))).doc;
  }
  return F.read(F.write(doc));
}
const t0 = Date.now();
let docs = 0;
for (; Date.now() - t0 < 14000 && docs < 700; docs++) {
  const doc = random({ word: true });
  // Word keeps no difference between an empty look and none, and a code line has the looks of its style.
  const back = F.read(await D.imports.docx(await bytesOf(await D.exports.docx(F.write(doc), 'Test'))));
  same(`docx, seed ${seed}, document ${docs}`, bare(doc), bare(back));
}
let mds = 0;
for (; Date.now() - t0 < 24000 && mds < 4000; mds++) {
  const doc = random(), md = D.write.markdown(doc), back = D.read.markdown(md);
  // Markdown has no alignment, no empty paragraphs, and joins looks that touch in its own way. The words have to be the same.
  const text = (d) => d.blocks.filter((b) => b.kind !== 'p' || b.a.list || F.plain(b.runs).trim()).map((b) => (b.kind === 'p' ? F.plain(b.runs).replace(/\s+/g, ' ').trim() : b.kind === 'table' ? b.rows.map((r) => r.cells.map((c) => c.map((p) => F.plain(p.runs)).join(' ').trim())) : b.kind));
  same(`markdown, seed ${seed}, document ${mds}\n${md}`, text(doc), text(back));
  const once = D.write.markdown(back); // the first time may drop what Markdown can't say, and after that it stays the same
  same(`markdown twice, document ${mds}`, once, D.write.markdown(D.read.markdown(once)));
}
console.log(`${docs} documents through Word, ${mds} through Markdown`);

// ---- one document with everything ----
{
  let d = D.read.markdown('# Title\n\n## Heading\n\nSome **bold**, *italic*, <u>under</u>, ~~struck~~, `code`, [a link](https://example.org) and H<sub>2</sub>O[^1].\n\n1. one\n2. two\n    1. deep\n    2. deeper\n3. three\n\nBetween.\n\n1. again\n\n- a\n    - b\n        - c\n\n- [x] done\n- [ ] open\n\n> A quote.\n\n```\nlet x = 1;\nlet y = 2;\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThe end.\n\n[^1]: A note with [a link](https://example.org/note).\n');
  d = E.addPic(d, E.caret(d.blocks[2].id), { type: 'image/png', bytes: PNG, w: 100, h: 60, alt: 'Picture' }).doc;
  d = E.setPara(d, E.placeOf(d, d.blocks[1].id), F.para(d.blocks[1].id, F.shape({ style: 'h1', align: 'center' }), d.blocks[1].runs));
  const id = F.newId(), end = d.blocks[d.blocks.length - 1];
  d = { ...d, suggestions: new Map([[id, { by: 'Emil', at: 1.7e12 }]]), header: ['Report', '', 'Draft'], footer: ['', 'Page {page} of {pages}', ''] };
  d = E.setPara(d, E.placeOf(d, end.id), F.para(end.id, F.NORMAL, [F.run('The end', F.PLAIN), F.run(' is near', F.look({ added: id })), F.run('.', F.look({ removed: id })), F.run(' Red', F.look({ color: '#b3261e', mark: '#fff3a3', size: 18 }))]));
  d = E.addBreak(d, E.caret(end.id)).doc;
  const c = E.addComment(d, { a: { id: d.blocks[3].id, at: 0 }, h: { id: d.blocks[3].id, at: 3 } }, 'Why one?', 'Mara');
  d = F.read(F.write(c.doc));
  const file = await bytesOf(await D.exports.docx(F.write(d), 'Everything'));
  same('everything', bare(d), bare(F.read(await D.imports.docx(file))));
  if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/everything.docx`, file); }
  const html = D.write.html(d, '<script>x</script>');
  check('html has no script', !/<script/i.test(html) && html.includes('&lt;script&gt;'));
  check('text', D.write.text(d).includes('3. three') && D.write.text(d).includes('[1] A note'));
}

// ---- what is newer, as Markdown, a page and text ----
{
  const md = '# Report\n\n[TOC]\n\n## First part\n\nIt is $\\frac{a}{b}$ and costs \\$5, see [below](#second-part).\n\n$$\\sum_{i=1}^{n} i$$\n\n---\n\n| Name | Price |\n| --- | ---: |\n| Soil | 280 |\n\n## Second part\n\nThe end.\n';
  let d = D.read.markdown(md); const kinds = d.blocks.map((b) => (b.kind === 'p' ? b.a.style || 'p' : b.kind)).join();
  check('markdown with more in it', kinds === 'title,toc,h1,p,p,rule,table,h1,p' && d.blocks[3].runs[1].o.eq === '\\frac{a}{b}' && F.plain(d.blocks[3].runs).includes('costs $5') && d.blocks[3].runs.at(-2).a.link === '#' + d.blocks[7].id && d.blocks[6].a.head === 1 && d.blocks[6].rows[1].cells[1][0].a.align === 'right', kinds + JSON.stringify(d.blocks[3]));
  check('and out again', D.write.markdown(d).replace(/\s+/g, '') === md.replace(/\s+/g, ''), D.write.markdown(d));
  d = E.joinCells(d, { a: { id: d.blocks[6].rows[0].cells[0][0].id, at: 0 }, h: { id: d.blocks[6].rows[0].cells[1][0].id, at: 0 } }).doc;
  d = E.setStyles(d, 'h1', { size: 30 }); d = E.setStyles(d, 'normal', { font: 'serif' });
  const h = D.write.html(d, 'x');
  check('a page', ['<math', '<hr>', '<nav><a href="#first-part"', '<h1 id="second-part">', 'href="#second-part"', '<th colspan="2">', 'font-size:30pt', 'font-family:Georgia'].every((x) => h.includes(x)), ['<math', '<hr>', '<nav><a href="#first-part"', '<h1 id="second-part">', 'href="#second-part"', '<th colspan="2">', 'font-size:30pt', 'font-family:Georgia'].filter((x) => !h.includes(x)).join() + h.slice(-2600));
  const s = D.review.suggest(d, E.type(d, E.caret(d.blocks[8].id, 3), ' very'), { by: 'Mara', sel: E.start(d) }).doc;
  check('what is suggested', D.write.html(s).includes('<ins> very</ins>') && D.write.markdown(s).includes('The very end.') && D.write.text(s).includes('The very end.'));
  for (const t of ['$5 and $6', 'a $ b $ c', '$x', '$$', '$$$$', 'cost: $20,000 and $30,000']) { const x = D.read.markdown(t); check('money is not an equation: ' + t, x.blocks.every((b) => b.runs.every((r) => !r.o)), JSON.stringify(x.blocks)); }
}

// ---- hostile and damaged ----
{
  const doc = async (body, more = []) => bytesOf(await Zip.zip([{ name: 'word/document.xml', data: body }, ...more], { pack: true }));
  const W = 'xmlns:w="x"', fails = async (name, b) => { try { await D.imports.docx(b); check(name, false, 'it opened'); } catch (e) { check(name, /Word/.test(e.message), e.message); } };
  await fails('not a zip', new Uint8Array(500).fill(7));
  await fails('empty', new Uint8Array());
  await fails('old Word', Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Array(600).fill(0)]));
  await fails('no document', await bytesOf(await Zip.zip([{ name: 'a.txt', data: 'x' }])));
  await fails('entities', await doc(`<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document ${W}><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>`));
  await fails('cut off', (await doc(`<w:document ${W}><w:body><w:p>`)).slice(0, 60));
  await fails('too deep', await doc(`<w:document ${W}><w:body>${'<w:sdt>'.repeat(5000)}`));
  const evil = F.read(await D.imports.docx(await doc(`<w:document ${W}><w:body><w:p><w:hyperlink r:id="r1"><w:r><w:t>&lt;img src=x onerror=alert(1)&gt;</w:t></w:r></w:hyperlink><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>HYPERLINK "javascript:alert(1)"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>click</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:body></w:document>`, [{ name: 'word/_rels/document.xml.rels', data: '<Relationships><Relationship Id="r1" Type="a/hyperlink" Target="javascript:alert(1)" TargetMode="External"/></Relationships>' }])));
  check('bad links are dropped', evil.blocks[0].runs.every((r) => !r.a.link) && F.plain(evil.blocks[0].runs) === '<img src=x onerror=alert(1)>click', JSON.stringify(evil.blocks[0]));
  // Every byte changed somewhere must end in a message or a document, never in anything else.
  const good = await bytesOf(await D.exports.docx(F.write(random({ word: true })), 'x'));
  for (let i = 0; i < 150; i++) { const b = good.slice(); for (let k = 0; k < 1 + rnd(4); k++) b[rnd(b.length)] = rnd(256); try { F.read(await D.imports.docx(b)); } catch (e) { check('a damaged file has a message', /Word/.test(e.message), e.stack); } }
  for (const s of ['[a]('.repeat(3000), '*'.repeat(20000), '**a '.repeat(3000), '['.repeat(5000), '`'.repeat(9999) + 'a', '> '.repeat(2000), '- '.repeat(3000), '<b>'.repeat(5000), '|'.repeat(5000) + '\n' + '|-'.repeat(5000), '![a]('.repeat(3000)]) { const t = Date.now(); D.read.markdown(s); check('markdown that is meant to be slow: ' + s.slice(0, 8), Date.now() - t < 1500, Date.now() - t); }
  check('markdown links', !JSON.stringify(D.read.markdown('[a](javascript:alert(1)) ![b](javascript:x) <javascript:y> [c]\n\n[c]: javascript:z').blocks).includes('"link"'));
}
console.log(`${bad} bad of ${n} checks`);
process.exit(bad ? 1 : 0);
