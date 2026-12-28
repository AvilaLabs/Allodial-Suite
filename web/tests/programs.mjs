// Documents and spreadsheets inside of Drive: writing at the same time in two browsers, history, search, and files of other programs.
import { live, sleep, F, lifeOf } from './live.mjs';
const words = (p, n) => p.js(`(async()=>{const f=${F(n)};return programOf(f).text(await bytesOf(f,cur(f)))})()`);
const screen = (p) => p.js(`$('dialog.viewer .docs-edit')?.textContent`);
const open = async (p, n) => { await p.click(p.item(n), { times: 2, wait: 300 }); };
const shut = async (w, p) => { await p.click('.viewbar [aria-label=Close]'); await w.until('it closes', () => p.js(`!$('dialog.viewer')`)); };
await live('programs', 7417, async (w) => {
  w.quiet = /dialog: beforeunload/; // it asks before a window goes that still has something to write down
  const A = await w.browser(), B = await w.browser(), a = await A.window(), b = await B.window();
  await a.ready(); await b.ready();
  await a.click(a.text('Add')); await a.shot('live-add'); await a.click(a.text('New document', '.popup, .menu'));
  await w.until('a new document opens', () => a.js(`!!$('dialog.viewer .docs-edit')`));
  await sleep(500); await a.click('.docs-edit');
  await a.type('The hedge is ours.');
  await w.until('what was written is stored', async () => (await words(a, 'Untitled.aldoc')).includes('The hedge is ours.'), 12000);
  await a.shot('live-doc');
  await w.until('it comes to the other browser', async () => (await b.names()).includes('Untitled.aldoc') && (await words(b, 'Untitled.aldoc')).includes('hedge'), 12000);
  await w.until('with a small picture', () => b.js(`!!${b.item('Untitled.aldoc')}.querySelector('.sheet p, .sheet strong')`));
  await open(b, 'Untitled.aldoc');
  await w.until('it opens there', async () => (await screen(b))?.includes('The hedge is ours.'));
  await sleep(300);
  await b.click('.docs-edit');
  // both write for a while, neither waiting for the other
  for (let i = 0; i < 8; i++) { await Promise.all([a.type(` a${i}`), b.type(` b${i}`)]); await sleep(700); }
  const all = [...Array(8).keys()].flatMap((i) => [`a${i}`, `b${i}`]);
  await w.until('both see all of it', async () => { const s = [await screen(a), await screen(b)]; return s.every((t) => all.every((x) => t.includes(x))) && s[0] === s[1]; }, 30000);
  w.check('nothing is there twice', (await screen(a)).split('hedge').length === 2 && (await Promise.all([screen(a), screen(b)])).every((t) => all.every((x) => t.split(x).length === 2)), await screen(a));
  await a.shot('live-doc-two');
  await shut(w, a); await shut(w, b);
  await w.until('one file, without a conflict', async () => (await a.names()).length === 1 && (await b.names()).length === 1 && await a.js(`![...S.files.values()].some(f=>f.clash)`), 15000);
  await a.safe(20000);
  w.check('the same bytes on both', await a.js(`cur(${F('Untitled.aldoc')}).body.size`) === await b.js(`cur(${F('Untitled.aldoc')}).body.size`));
  // written apart, without either being open
  const put = (p, s) => p.js(`(async()=>{const f=${F('Untitled.aldoc')},P=Docs,b=await bytesOf(f,cur(f)),t=new TextDecoder().decode(b).replace('hedge is','hedge ${s} is'),n=new TextEncoder().encode(t);change([[f,{body:holding(P,n),size:n.length,ver:null,on:f.head}]],'edited');return t.includes('${s}')})()`);
  w.check('both change it', (await Promise.all([put(a, 'north'), put(b, 'south')])).every(Boolean));
  await w.until('both edits are in it on both', async () => { const s = [await words(a, 'Untitled.aldoc'), await words(b, 'Untitled.aldoc')]; return s[0] === s[1] && /north/.test(s[0]) && /south/.test(s[0]); }, 20000);
  await sleep(1000);
  w.check('without a second file', (await a.names()).length === 1 && (await b.names()).length === 1, [await a.names(), await b.names()]);
  await a.click('[data-go=deleted]', { wait: 400 }); w.check('and without anything in the deleted files', (await a.names()).length === 0, await a.names()); await a.click('[data-go=files]', { wait: 300 });
  // history, and an old version while it is open on the other side
  await open(b, 'Untitled.aldoc'); await w.until('open again', async () => (await screen(b))?.includes('a7'));
  await open(a, 'Untitled.aldoc'); await w.until('and here', async () => (await screen(a))?.includes('a7'));
  await a.click(a.text('History', '.viewbar'), { wait: 900 }); await a.shot('live-doc-history');
  const now = () => a.js(`$('dialog.viewer .moment strong').textContent`), many = +await a.js(`${F('Untitled.aldoc')}.v.length`);
  let back = 0; while (back < 60) { const is = await a.js(`$('dialog.viewer .tape').getAttribute('aria-valuetext')`); await a.click('[aria-label="Older version"]'); await sleep(700); if (await a.js(`$('dialog.viewer .tape').getAttribute('aria-valuetext')`) === is) break; back++; }
  w.check('writing without a break is one step', back > 0 && back < many / 3, [back, many]);
  for (let i = 0; i <= back + 1; i++) { await a.click('[aria-label="Newer version"]'); await sleep(700); }
  w.check('and forward again to the end', await now() === 'Now', await now());
  w.check('an old version can only be read', await a.js(`$('dialog.viewer').program.el.querySelector('.docs-edit')?.isContentEditable!==true`));
  for (let i = 0; i < 40 && await a.js(`!$('dialog.viewer .docs-edit')||$('dialog.viewer .docs-edit').textContent.includes('a7')||$('[aria-label="Older version"]')==null`); i++) { await a.click('[aria-label="Older version"]'); await sleep(250); }
  const old = await screen(a);
  await a.click(a.text('Bring this version back')); await sleep(300);
  await w.until('the old version is back on the other screen', async () => (await screen(b)) === old && !old.includes('a7'), 15000);
  await sleep(1500); await b.click('.docs-edit'); await b.type('The hedge is after');
  await w.until('and writing goes on from it', async () => { const t = await words(a, 'Untitled.aldoc'); return t.includes('after') && !t.includes('a7'); }, 15000);
  // news comes between pressing and letting go
  await b.safe(20000);
  const x = await b.pos('.viewbar [aria-label=Close]');
  await b.mouse('mouseMoved', ...x, { button: 'none' }); await b.mouse('mousePressed', ...x); await put(a, 'late'); await sleep(1500); await b.mouse('mouseReleased', ...x);
  await w.until('a press isn’t lost when news comes', () => b.js(`!$('dialog.viewer')`), 5000);
  await w.until('and the news comes too', async () => (await words(b, 'Untitled.aldoc')).includes('late'));
  // search
  await a.click('.search input'); await a.type('hedge');
  await w.until('found by what is inside', () => a.js(`[...document.querySelectorAll('.item')].some(e=>e.textContent.includes('hedge'))`));
  await a.js(`(search.value='',search.dispatchEvent(new Event('input')))`);
  // a spreadsheet
  await a.click(a.text('Add')); await a.click(a.text('New spreadsheet', '.popup, .menu'));
  await w.until('a new spreadsheet opens', () => a.js(`!!$('dialog.viewer .als canvas')`));
  await sleep(500);
  for (const x of ['12', '30', '=A1+A2']) { await a.type(x); await a.key('Enter'); }
  await sleep(600); await a.shot('live-sheet');
  await shut(w, a);
  await w.until('it is worked out', async () => /42/.test(await words(a, 'Untitled.alsheet')), 5000);
  await w.until('and it is on the other computer', async () => (await b.names()).includes('Untitled.alsheet') && /42/.test(await words(b, 'Untitled.alsheet')), 15000);
  // the same cell and others, apart from each other
  await open(a, 'Untitled.alsheet'); await open(b, 'Untitled.alsheet');
  await w.until('open in both', async () => await a.js(`!!$('dialog.viewer .als canvas')`) && await b.js(`!!$('dialog.viewer .als canvas')`)); await sleep(600);
  for (const x of ['1', '2', '3']) { await a.key('ArrowRight'); await b.key('ArrowDown'); await b.key('ArrowDown'); await b.key('ArrowDown'); await Promise.all([a.type(`a${x}`), b.type(`b${x}`)]); await Promise.all([a.key('Enter'), b.key('Enter')]); await sleep(1500); }
  await w.until('both have all cells', async () => { const s = [await words(a, 'Untitled.alsheet'), await words(b, 'Untitled.alsheet')]; return s[0] === s[1] && ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', '42'].every((x) => s[0].includes(x)); }, 30000);
  await a.shot('live-sheet-two');
  await shut(w, a); await shut(w, b);
  // a Word file
  await a.js(`(async()=>{const x=await Docs.exports.docx(await Docs.imports.md(new TextEncoder().encode('# River plot\\n\\nFour stones.')),'Plan');await addReal([new File([x],'Plan.docx')])})()`);
  await w.until('a Word file is there', async () => (await a.names()).includes('Plan.docx')); await sleep(700);
  await open(a, 'Plan.docx'); await sleep(300); await a.shot('live-docx');
  await a.click(a.text('Open in Docs')); 
  await w.until('it opens as a document', async () => (await screen(a))?.includes('Four stones.'));
  await a.key('Escape'); await sleep(300);
  w.check('Escape doesn’t close what you write in', await a.js(`!!$('dialog.viewer')`));
  await shut(w, a);
  w.check('beside the one from Word', (await a.names()).includes('Plan.docx') && (await a.names()).includes('Plan.aldoc'), await a.names());
  await a.safe(20000); await a.shot('live-programs');
  // a table of another program, which opens as text
  await a.add([['Costs.csv', 'What,Cost,Part\nTimber,120,007\nNails,8,012\n']]); await w.until('a table is there', async () => (await a.names()).includes('Costs.csv')); await sleep(700);
  await open(a, 'Costs.csv'); await w.until('it opens as text', () => a.js(`$('dialog.viewer textarea')?.value.includes('Timber')`));
  await a.click(a.text('Open in Sheets', '.viewbar')); await w.until('it shows first how it is read', () => a.js(`/Zeros in front/.test($('dialog.als-dialog[open], dialog[open].wide')?.innerText)`)); await a.shot('live-csv-first');
  await a.click(a.text('Cancel', 'dialog.wide')); await sleep(300); w.check('and leaves it if somebody says so', (await a.js(`!!$('dialog.viewer textarea')&&![...S.files.values()].some(f=>cur(f)?.name==='Costs.alsheet')`)));
  await a.click(a.text('Open in Sheets', '.viewbar')); await sleep(300); await a.click(a.text('Open', 'dialog.wide'));
  await w.until('and then as a spreadsheet', () => a.js(`!!$('dialog.viewer .als canvas')`)); await sleep(500); await a.shot('live-csv');
  await shut(w, a);
  w.check('with everything in it, and the zeros in front', /Timber[^]*120[^]*007/.test(await words(a, 'Costs.alsheet')), await words(a, 'Costs.alsheet'));
  // the window goes away in the middle of a word
  await open(a, 'Plan.aldoc'); await w.until('open', async () => (await screen(a))?.includes('Four')); await sleep(300); await a.click('.docs-edit');
  await a.type('Last words. '); await a.load(); await a.ready();
  await w.until('what was typed last is still there', async () => (await words(a, 'Plan.aldoc')).includes('Last words.'), 12000);
});
