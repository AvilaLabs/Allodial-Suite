// Gives a Word file made here to LibreOffice, if there is one, and reads what it makes of it. It runs without a window and with
// a profile of its own, so one that is open is left alone.
//   node web/docs/tests/office.mjs
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
require('../review.js'); require('../convert.js');
const D = require('../docx.js'), F = D.format, E = D.edit;
const SOFFICE = ['/usr/bin/soffice', '/usr/local/bin/soffice', '/Applications/LibreOffice.app/Contents/MacOS/soffice'].find(existsSync);
if (!SOFFICE) { console.log('no LibreOffice here, nothing was tried'); process.exit(0); }
const TMP = existsSync('/dev/shm') ? '/dev/shm/allodial-docs' : join(tmpdir(), 'allodial-docs');
mkdirSync(TMP, { recursive: true });
const dir = mkdtempSync(TMP + '/office-');
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'BAD ', name, ok ? '' : String(extra).slice(0, 1500)); };
try {
  let d = D.read.markdown('# Title\n\n## Heading\n\nSome **bold** and *italic* with [a link](https://example.org/) and a note[^1].\n\n5. five\n6. six\n    1. deep\n7. seven\n\nBetween.\n\n1. again\n\n- a\n    - b\n\n- [x] done\n- [ ] open\n\n> A quote.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nThe end.\n\n[^1]: The note.\n');
  d = E.addBreak(d, E.caret(d.blocks[d.blocks.length - 1].id)).doc;
  const c = E.addComment(d, { a: { id: d.blocks[2].id, at: 0 }, h: { id: d.blocks[2].id, at: 4 } }, 'A comment', 'Mara');
  d = { ...c.doc, header: ['Left', '', 'Right'], footer: ['', '{page} / {pages}', ''] };
  writeFileSync(dir + '/a.docx', new Uint8Array(await (await D.exports.docx(F.write(d), 'Test')).arrayBuffer()));
  const make = (to, out, ...names) => execFileSync(SOFFICE, [`-env:UserInstallation=file://${dir}/profile`, '--headless', '--convert-to', to, '--outdir', dir + out, ...(names.length ? names : ['a.docx']).map((n) => `${dir}/${n}`)], { stdio: 'ignore', timeout: 100000 });
  make('docx', '/again'); make('txt:Text', '');
  const said = readFileSync(dir + '/a.txt', 'utf8');
  check('LibreOffice reads the text and the numbers of the lists', ['Title', 'Some bold and italic', '5. five', '6. six', 'a. deep', '7. seven', '1. again', 'A quote.', 'The end.'].every((x) => said.includes(x)), said);
  const back = F.read(await D.imports.docx(new Uint8Array(readFileSync(dir + '/again/a.docx'))));
  // Its own file says the same things in its own way.
  check('and what it writes is read here again', D.write.markdown(back) === D.write.markdown(d), D.write.markdown(back));
  check('with the comment, the header and the footer', [...back.comments.values()].map((x) => x.text + x.quote).join() === 'A commentSome' && back.header.join('|') === 'Left||Right' && back.footer.join('|') === '|{page} / {pages}|', JSON.stringify([[...back.comments.values()], back.header, back.footer]));

  // All that is newer: a file of its own, there and back.
  {
    const P = (t, a, l) => F.para(F.newId(), F.shape(a), typeof t === 'string' ? (t ? [F.run(t, F.look(l))] : []) : t), eq = (e) => F.run(F.OBJECT, F.PLAIN, F.thing({ eq: e })), at = (d, t) => E.caret(E.places(d).all.find((p) => F.plain(E.blockAt(d, p).runs).startsWith(t)).id);
    const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAIAAAB1kpiRAAAAEUlEQVR4nGMQTPDHgxgGrzQATCItAX9aEX8AAAAASUVORK5CYII=', 'base64')), one = P('Here it starts', { style: 'h1' });
    let e = F.make({ page: F.page({ size: 'a4', margins: [20, 25, 25, 20] }), styles: F.readStyles({ normal: { font: 'serif', size: 12, line: 1.4 }, h1: { size: 24, color: '#11604f', font: 'sans' }, quote: { i: 1 } }), header: ['{title}', '', '{page}'],
      blocks: [P('The title', { style: 'title' }), F.mark('toc', { levels: 2 }), one, P([F.run('It follows that '), eq('x = (-b +- sqrt(b^2 - 4a c))/(2a)'), F.run(' and more.')]), P([eq('sum_(i=1)^n i^2 = (n(n+1)(2n+1))/6')], { align: 'center' }), P('Beside a picture there is text, and it goes on for a while so that there is something beside it. '.repeat(5)), P('What is below it', { style: 'caption' }), P('A second part', { style: 'h2' }),
        P([F.run('See '), F.run('the start', F.look({ link: '#' + one.id })), F.run(' and '), F.run('typed', F.look({ font: 'mono' }))]), F.mark('rule', {}), P('Said by somebody.', { style: 'quote' }), P('שלום לכולם'), P('The end.')] });
    e = E.addPic(e, at(e, 'Beside'), { type: 'image/png', bytes: PNG, w: 160, h: 96, alt: 'A leaf' }).doc;
    e = { ...e, blocks: e.blocks.map((b) => (b.kind === 'p' && b.runs.some((r) => r.o?.pic) ? F.para(b.id, b.a, b.runs.map((r) => (r.o?.pic ? F.run(F.OBJECT, r.a, F.thing({ ...r.o, side: 'right', crop: [0, 0.2, 0, 0.1] })) : r))) : b)) };
    e = E.addTable(e, at(e, 'Said'), 4, 3).doc;
    const cell = (r, c) => { const t = e.blocks.find((b) => b.kind === 'table'); return E.caret(t.rows[r].cells[c][0].id); };
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) e = E.type(e, cell(r, c), `${'ABC'[c]}${r + 1}`).doc;
    e = E.setTable(e, cell(0, 0), { head: 1 }).doc; e = E.lookCells(e, cell(3, 2), { fill: '#ffeecc', across: 'bottom' }).doc;
    e = E.joinCells(e, { a: cell(1, 0).h, h: cell(2, 1).h }).doc;
    const step = (f) => { const n = f(e); e = D.review.suggest(e, n, { by: 'Mara', sel: E.start(e) }).doc; };
    step((x) => E.type(x, { a: { id: at(x, 'The end').h.id, at: 4 }, h: { id: at(x, 'The end').h.id, at: 7 } }, 'very last')); step((x) => E.letters(x, { a: { id: at(x, 'A second').h.id, at: 2 }, h: { id: at(x, 'A second').h.id, at: 8 } }, () => ({ i: 1 })));
    e = F.read(F.write(e));
    writeFileSync(dir + '/new.docx', new Uint8Array(await (await D.exports.docx(F.write(e), 'Test')).arrayBuffer()));
    make('docx', '/again', 'new.docx');
    if (process.env.OUT) { make('pdf', '/again', 'new.docx'); mkdirSync(process.env.OUT, { recursive: true }); for (const n of ['new.docx', 'again/new.docx', 'again/new.pdf']) copyFileSync(`${dir}/${n}`, `${process.env.OUT}/${n.replace('/', '-')}`); }
    for (const [who, file] of [['here', 'new.docx'], ['LibreOffice', 'again/new.docx']]) {
      const n = F.read(await D.imports.docx(new Uint8Array(readFileSync(`${dir}/${file}`)))), kinds = n.blocks.map((b) => (b.kind === 'p' ? b.a.style || 'p' : b.kind)), t = n.blocks.find((b) => b.kind === 'table'), all = n.blocks.filter(F.isPara), find = (s) => all.find((b) => F.plain(b.runs).includes(s)), g = t && E.regionsOf(t)?.at, last = find('The '), J = (x) => JSON.stringify(x);
      const ok = (name, yes, x) => check(`${who}: ${name}`, yes, J(x));
      ok('every part is there', kinds.join() === 'title,toc,h1,p,p,p,caption,h2,p,rule,table,quote,p,p' || kinds.join() === e.blocks.map((b) => (b.kind === 'p' ? b.a.style || 'p' : b.kind)).join(), kinds);
      ok('the styles', J(n.styles) === J(e.styles), n.styles);
      ok('equations', all.flatMap((b) => b.runs.filter((r) => r.o?.eq)).length === 2 && all.flatMap((b) => b.runs.filter((r) => r.o?.eq)).map((r) => D.math.mathml(r.o.eq)).join() === ['x = (-b +- sqrt(b^2 - 4a c))/(2a)', 'sum_(i=1)^n i^2 = (n(n+1)(2n+1))/6'].map((q) => D.math.mathml(q)).join(), all.flatMap((b) => b.runs.filter((r) => r.o?.eq)).map((r) => r.o.eq));
      const pic = all.flatMap((b) => b.runs).find((r) => r.o?.pic)?.o; ok('the picture beside the text, cut off', pic?.side === 'right' && pic.crop?.every((v, i) => Math.abs(v - [0, 0.2, 0, 0.1][i]) < 0.01) && pic.alt === 'A leaf', pic);
      ok('the table', t?.a.head === 1 && g?.[1][0]?.down === 2 && g[1][0].across === 2 && F.factsOf(t).text.replace(/\s+/g, ' ').trim() === F.factsOf(e.blocks.find((b) => b.kind === 'table')).text.replace(/\s+/g, ' ').trim() && t.rows[3].looks[t.cols[2].id]?.fill === '#ffeecc' && t.rows[3].looks[t.cols[2].id]?.across === 'bottom' && !t.rows[0].cells[0][0].runs[0].a.b, [t?.a, g, t?.rows.map((r) => r.looks), t?.rows[0]]);
      ok('a link inside', find('See ')?.runs.find((r) => r.a.link)?.a.link === '#' + find('Here it starts')?.id, find('See '));
      ok('letters like typed ones', find('See ')?.runs.some((r) => r.a.font === 'mono' && r.t === 'typed'), find('See '));
      ok('suggestions', J(['taken', 'refused'].map((_, i) => F.textOf(E.settleAll(n, () => true, !i)).includes(i ? 'The end.' : 'The very last.'))) === '[true,true]' && n.suggestions.size === 2 && [...n.suggestions.values()].every((x) => x.by === 'Mara'), [n.suggestions.size, all[all.length - 1]]);
      ok('the header', n.header.join('|') === '{title}||{page}', n.header);
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${bad} bad`);
process.exit(bad ? 1 : 0);
