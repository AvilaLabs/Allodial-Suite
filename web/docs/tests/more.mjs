// What is done by hand with everything beyond plain text: signs that turn into others, the lists of commands, starting points, the bars at
// words, pictures and cells, the handles of a table, equations, suggestions, comparing, styles, header and footer, contents, focus.
//   node web/docs/tests/more.mjs
import { live, sleep, CTRL, ALT, SHIFT } from './live.mjs';

await live('more', 7508, async (w) => {
  const t = await w.window(), { check } = w, n = (s) => t.js(s);
  const click = async (x, within) => { await t.click(t.button(x, within)); await sleep(70); };
  const line = async (i = 0) => (await t.lines())[i], blocks = () => n(`Docs.now().doc.blocks.map(b=>b.kind==='p'?(b.a.style||b.a.list||'p'):b.kind).join()`), rect = (s) => n(`(()=>{const r=document.querySelector(${JSON.stringify(s)}).getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
  const mid = async (s) => { const [x, y, a, b] = await rect(s); return [x + a / 2, y + b / 2]; };
  const honest = async (what) => check(`${what}: the page shows what the document says`, await n(`(()=>{const e=Docs.now(),F=Docs.format;return [...document.querySelectorAll('.docs-edit .para')].every(p=>{const b=Docs.edit.get(e.doc,p.dataset.id);return b&&F.length(b.runs)>=p.to})})()`));

  // Signs.
  await n(`Object.defineProperty(navigator,'language',{value:'en-GB',configurable:true})`);
  await t.open('x'); await t.at(0, 1); await t.type(' "It\'s," she said -- \'yes\'...');
  check('quotes and dashes', (await line()) === 'x “It’s,” she said – ‘yes’…', await line());
  await t.key('z', CTRL); check('taking one back leaves what was typed', (await line()) === 'x “It’s,” she said – ‘yes’...', await line());
  await t.type(' ok'); check('and it stays that way', (await line()).endsWith('’... ok'), await line());
  await t.open('x'); await t.at(0, 1); await t.type(' 1990--95 and so--well'); check('a short dash between numbers, a long one between words', (await line()) === 'x 1990–95 and so—well', await line());
  await t.open('a'); await t.at(0, 1); await t.type(' **bold** and *it* `c` ~~s~~ done');
  check('signs around words', await n(`Docs.now().doc.blocks[0].runs.map(r=>r.t+Object.keys(r.a).join('')).join('|')`) === 'a |boldb| and |iti| |ccode| |ss| done', await n(`Docs.now().doc.blocks[0].runs.map(r=>r.t+Object.keys(r.a).join('')).join('|')`));
  await t.open('a'); await t.at(0, 1); await t.type(' $$'); check('two dollars are the sign of bitcoin', (await line()) === 'a ₿', await line()); await t.key('Backspace'); await t.type('x^2$$!');
  check('an equation while typing', await n(`Docs.now().doc.blocks[0].runs[1].o?.eq==='x^2'&&!!document.querySelector('.docs-edit .eq svg')`));
  await t.open('```\ncode\n```'); await t.at(0, 4); await t.type(' "a" -- **b**'); check('nothing of that in code', (await line()) === 'code "a" -- **b**', await line());
  await t.open('One\n\nTwo'); await t.at(0, 3); await t.key('Enter'); await t.type('---'); await t.key('Enter'); await t.type('After');
  check('three dashes make a line', (await blocks()) === 'p,rule,p,p' && (await line(2)) === 'After', [await blocks(), await t.lines()]);
  await t.key('Home'); await t.key('Backspace'); check('Backspace takes it away', (await blocks()) === 'p,p,p', await blocks());

  // A / in an empty line, and all commands.
  await t.open('One'); await t.at(0, 3); await t.key('Enter'); await t.type('/quo'); await sleep(50);
  check('what fits best is first', await n(`document.querySelector('.docs-slash [aria-selected=true] .name').textContent`) === 'Quote');
  await t.key('Enter'); await t.type('Said'); check('and puts it in', (await blocks()) === 'p,quote' && (await line(1)) === 'Said', [await blocks(), await t.lines()]);
  await t.key('Enter'); await t.key('Enter'); await t.type('/'); await sleep(40); await t.key('Escape'); await sleep(40); check('Escape leaves the sign', !(await n(`!!document.querySelector('.docs-slash')`)) && (await t.lines()).at(-1) === '/');
  await t.type(' and/or'); check('and more can be written', (await t.lines()).at(-1) === '/ and/or');
  await t.at(0, 0, 0, 3); await t.key('/', CTRL); await sleep(80); await t.type('bold'); await sleep(50); await t.key('Enter'); await sleep(80);
  check('a command by its name', await n(`Docs.now().doc.blocks[0].runs[0].a.b===1&&!document.querySelector('.docs-palette')&&document.activeElement===Docs.now().edit`));
  await t.key('/', CTRL); await sleep(60); const bad = await n(`Docs.now().around.commands().filter(c=>!c.name||!c.run||!c.group).length`); check('every command has a name and does something', bad === 0); await t.key('Escape');

  // Starting points.
  for (const s of ['Letter', 'Report', 'Notes', 'CV']) {
    await n(`Docs.page.show(Docs.format.write(Docs.format.make({})),'New')`); await sleep(300); await click(s); await t.type('Mara');
    check(`${s}: the first words are there to be written over`, (await line()) === 'Mara' && (await n(`Docs.now().doc.blocks.length`)) > 6 && !(await n(`!!document.querySelector('.docs-starts')`)), await line());
    check(`${s}: it reads back the same`, await n(`(()=>{const F=Docs.format,b=F.write(Docs.now().doc),c=F.write(F.read(b));return b.length===c.length&&b.every((x,i)=>x===c[i])})()`));
    check(`${s}: it fits on one page`, await n(`(Docs.now().layout.run(),Docs.now().layout.count)`) === 1);
  }

  // A table by hand.
  await t.open('| n | m |\n| --- | --- |\n| b | 2 |\n| a | 10 |\n| c | 1 |\n\nEnd');
  const cells = () => n(`Docs.now().doc.blocks[0].rows.map(r=>r.cells.map(c=>Docs.format.plain(c[0].runs)).join(':')).join()`);
  const at = await mid('.docs-edit tr:nth-child(2) td:nth-child(2)');
  await t.mouse('mouseMoved', ...at); await sleep(60); check('handles', await n(`document.querySelectorAll('.docs-grip').length`) === 4);
  await t.click('.docs-grip.col'); await sleep(60); await click('Sort, largest first', '.docs-menu'); check('in order of a column', (await cells()) === 'n:m,a:10,b:2,c:1', await cells());
  await t.mouse('mouseMoved', ...at); await sleep(60); const g = await mid('.docs-grip.row'); await t.drag(g, [g[0], g[1] + 92]); await sleep(80); check('pulling a row somewhere else', (await cells()) === 'n:m,b:2,c:1,a:10', await cells());
  await t.mouse('mouseMoved', ...at); await sleep(60); await t.mouse('mouseMoved', at[0] + 2, at[1]); await t.click('.docs-grip.right'); await sleep(80); check('a column more', (await cells()).startsWith('n:m:,b:2:'), await cells());
  await t.mouse('mouseMoved', ...at); await sleep(60); await t.click('.docs-grip.down'); await sleep(80); check('a row more', (await cells()).endsWith(',::'), await cells());
  const p = await mid('.docs-edit tr:nth-child(2) td:nth-child(1)'), q = await mid('.docs-edit tr:nth-child(3) td:nth-child(2)'); await t.drag(p, q); await sleep(100);
  check('four cells are selected', await n(`document.querySelectorAll('.docs-edit td.in').length`) === 4 && await n(`document.querySelector('.docs-mini')?.kind`) === 'cells');
  await click('Make one cell of them', '.docs-mini'); check('one cell of four', await n(`(()=>{const c=document.querySelector('.docs-edit tr:nth-child(2) td');return c.rowSpan===2&&c.colSpan===2&&c.querySelectorAll('.para').length===4})()`), await n(`document.querySelector('.docs-edit table').outerHTML.slice(0,900)`));
  await honest('larger cells'); await t.key('z', CTRL); await sleep(50); check('taking it back', (await cells()).startsWith('n:m:,b:2:,c:1:'), await cells());

  // Pictures.
  await t.open('Before'); await t.at(0, 6);
  await n(`(async()=>{const c=document.createElement('canvas');c.width=300;c.height=200;c.getContext('2d').fillRect(0,0,300,200);await Docs.now().addPics([new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'})])})()`); await sleep(100);
  await t.click('.docs-edit .pic'); await sleep(80); check('the bar of a picture', await n(`document.querySelector('.docs-mini')?.kind`) === 'pic');
  await click('Text to the left of it', '.docs-mini'); check('text beside it', await n(`getComputedStyle(document.querySelector('.docs-edit .pic')).float`) === 'right');
  await click('Cut off the edges', '.docs-mini'); const l = await mid('.docs-cut .l'); await t.drag(l, [l[0] + 75, l[1]]); await t.key('Enter'); await sleep(80);
  const o = await n(`Docs.now().doc.blocks[0].runs.find(r=>r.o).o`); check('the edge is cut off', Math.abs(o.crop?.[3] - 0.25) < 0.02 && Math.abs(o.w - 225) < 6 && Math.abs(o.h - 200) < 2, o);
  await click('Caption', '.docs-mini'); await t.type('A black one'); check('a caption', (await blocks()) === 'p,caption' && (await line(1)) === 'A black one', [await blocks(), await t.lines()]);

  // Equations.
  await t.open('So '); await t.at(0, 2); await t.type(' '); await t.key('e', CTRL | ALT); await sleep(60); await t.type('a/b'); await t.key('Enter'); await sleep(60); await t.type(' holds');
  check('an equation', await n(`Docs.now().doc.blocks[0].runs.some(r=>r.o?.eq==='a/b')`) && (await line()).endsWith(' holds'));
  await t.click('.docs-edit .eq'); await sleep(80); await t.key('a', CTRL); await t.type('c/d'); await t.key('Enter'); await sleep(60); check('changing it', await n(`Docs.now().doc.blocks[0].runs.find(r=>r.o).o.eq`) === 'c/d');

  // Suggesting.
  await t.open('One two three.\n\nFour.'); await t.at(0, 4, 0, 7); await t.key('s', CTRL | ALT); await t.type('five'); await sleep(80);
  check('a suggestion', await n(`document.querySelector('.docs-edit .added')?.textContent==='five'&&document.querySelector('.docs-edit .removed')?.textContent==='two'&&document.querySelectorAll('.docs-card.edit').length===1`));
  await t.key('Backspace'); await t.key('Backspace'); check('one’s own letters go at once', await n(`document.querySelector('.docs-edit .added').textContent`) === 'fi');
  for (let i = 0; i < 4; i++) await t.key('Backspace'); check('and Backspace goes on past what is taken out', await n(`[...document.querySelectorAll('.docs-edit .removed')].map(e=>e.textContent).join('')`).then((s) => s === 'e two' || s === ' two' || s.endsWith('two') && s.length > 3), await n(`document.querySelector('.docs-edit .para').innerHTML`));
  await t.at(1, 5); await t.key('Enter'); await t.type('New line'); await sleep(60);
  const all = await n(`Docs.edit.edits(Docs.now().doc).length`); await click('Review'); await n(`[...document.querySelectorAll('.docs-menu button')].find(b=>b.textContent.startsWith('Refuse all')).click()`); await sleep(80);
  check('refusing all gives the old text', all >= 2 && (await t.lines()).join('|') === 'One two three.|Four.', [all, await t.lines()]);
  await t.key('s', CTRL | ALT); await t.at(1, 5); await t.type('!'); check('and changes are changes again', (await line(1)) === 'Four.!' && !(await n(`!!document.querySelector('.docs-edit .added')`)));

  // Comparing.
  await n(`Docs.now().around.compare(Docs.format.write(Docs.read.markdown('One two three.\\n\\nFive.')),'another')`); await w.until('the comparison', () => n(`!!document.querySelector('.docs-compare .docs-leaf')`)); await sleep(150);
  check('what is different', await n(`(()=>{const c=document.querySelector('.docs-compare');return c.querySelector('.removed').textContent.includes('Five')&&c.querySelector('.added').textContent.includes('Four')})()`), await n(`document.querySelector('.docs-compare .docs-edit').innerHTML`));
  await t.key('Escape'); await sleep(80); check('it closes and changed nothing', !(await n(`!!document.querySelector('.docs-compare')`)) && (await line(1)) === 'Four.!');

  // Styles, contents, header, focus, headings.
  await t.open('# One\n\nText\n\n## Two\n\nText\n\n# Three\n\nEnd'); await t.at(1, 0); await n(`Docs.now().do('addToc')`); await sleep(80);
  check('contents', await n(`[...document.querySelectorAll('.docs-edit .toc a')].map(a=>a.children[0].textContent+a.children[2].textContent).join()`) === 'One1,Two1,Three1', await n(`document.querySelector('.docs-edit .toc')?.innerText`));
  await n(`{const e=Docs.now(),b=e.doc.blocks.find(b=>b.a?.style==='h2');e.go({id:b.id,at:3})}`); await t.type(' more'); await sleep(60); check('they follow the text', await n(`document.querySelector('.docs-edit .toc').textContent.includes('Two more')`));
  await n(`Docs.now().around.looks('h1')`); await sleep(60); await click('With serifs', '.docs-looks'); await n(`{const i=document.querySelector('.docs-looks input[type=number]');i.value=30;i.dispatchEvent(new Event('change'))}`); await sleep(60); await click('Done');
  check('a style for the whole document', await n(`[...document.querySelectorAll('.docs-edit .h1')].every(e=>getComputedStyle(e).fontSize==='40px'&&/Palat|Georgia|Iowan/.test(getComputedStyle(e).fontFamily))`));
  await click('Headings'); await sleep(200);
  const a = await mid('.docs-side button:nth-of-type(3)'), b = await mid('.docs-side button:nth-of-type(1)'); await t.drag(a, [b[0], b[1] - 14]); await sleep(120);
  check('pulling a heading moves its part', (await t.lines()).filter((x) => /One|Two|Three|End/.test(x)).join() === 'Three,End,One,Two more', await t.lines()); await click('Headings');
  const s = await rect('.docs-sheet'), y = s[1] + 40; await t.click([s[0] + s[2] / 2, y], { times: 2 }); await sleep(100); check('two clicks at the top open the header', await n(`!!document.querySelector('.docs-margin.top')`));
  await click('Page of pages', '.docs-margin'); await t.key('Enter'); await sleep(80); check('and it is on the page', await n(`document.querySelector('.docs-sheet').textContent`) === 'Page 1 of 1', await n(`document.querySelector('.docs-sheet').textContent`));
  await t.key('f', CTRL | SHIFT); await sleep(80); check('nothing but the writing', await n(`getComputedStyle(document.querySelector('.docs-bar')).display`) === 'none'); await t.key('Escape'); await sleep(60); check('and back', await n(`getComputedStyle(document.querySelector('.docs-bar')).display`) !== 'none');

  // Pasting.
  await t.open('x'); await t.at(0, 1); await n(`(()=>{const d=new DataTransfer();d.setData('text/html','<b>bold</b> text');d.setData('text/plain','bold text');return Docs.now().paste(d)})()`); await sleep(60); await click('Without formatting');
  check('pasted, and then plain', (await line()) === 'xbold text' && await n(`Docs.now().doc.blocks[0].runs.length`) === 1, await line());

  // Two columns, and a comment on the first page after it.
  await t.open('Words that go on. '.repeat(900)); await n(`{const e=Docs.now();e.apply({doc:{...e.doc,page:Docs.format.page({...e.doc.page,columns:2})},sel:e.sel});e.resize();e.show()}`); await sleep(100);
  check('two columns', await n(`(()=>{const [a,b]=document.querySelectorAll('.docs-edit .docs-leaf');const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return x.top===y.top&&y.left>x.right-1})()`));
  const c2 = await n(`(()=>{const r=document.querySelectorAll('.docs-edit .docs-leaf')[1].getBoundingClientRect();return [r.left+40,r.top+200]})()`); await t.click(c2); check('a click in the second', await n(`(()=>{const e=Docs.now(),b=e.caretBox();return Math.abs(b.top-${c2[1]})<24&&Math.abs(b.left-${c2[0]})<24})()`));
  await honest('columns');

  // A header with the title follows it while somebody types, and the pages beside the one with the cursor stay in place.
  await t.open('# Plan\n\n' + 'Words that go on. '.repeat(900)); await n(`{const e=Docs.now();e.apply({doc:{...e.doc,header:['{title}','',''],footer:['','{page} of {pages}','']},sel:e.sel})}`); await sleep(150);
  await t.at(0, 4); await n(`window.kept=[...document.querySelectorAll('.docs-leaf')]`); await t.type(' B'); await sleep(80);
  check('the title in the header follows', await n(`[...document.querySelectorAll('.docs-slots')].filter(e=>e.textContent==='Plan B').length>=2`), await n(`[...document.querySelectorAll('.docs-slots')].map(e=>e.textContent)`));
  check('no page is made again for a letter', await n(`kept.length>1&&kept.every(e=>e.isConnected)`));

  // A phone.
  await t.c('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await t.c('Emulation.setTouchEmulationEnabled', { enabled: true });
  const tap = async (q) => { const [x, y] = await mid(q); await t.c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await t.c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(400); };
  await t.open('Some words $$x^2$$ and more\n\nAnother line'); await sleep(200);
  await n(`{const e=Docs.now(),b=e.doc.blocks[0];e.go({id:b.id,at:11},{id:b.id,at:12})}`); await sleep(150);
  check('a phone: the equation is selected', await n(`!!Docs.now().pic&&document.querySelector('.docs-edit').getBoundingClientRect().width<=390`));
  await tap('.docs-edit .para:nth-child(2)'); check('a phone: a tap somewhere else lets go of it', await n(`(()=>{const e=Docs.now();return !e.pic&&e.sel.h.id===e.doc.blocks[1].id&&!e.root.hasAttribute('data-thing')})()`));
  await tap('.docs-bar [data-do=more]'); check('a phone: everything else is one tap away and on the screen', await n(`(()=>{const m=[...document.querySelectorAll('.docs-menu, .docs-sheetlet')].map(e=>e.getBoundingClientRect()).find(r=>r.width);return !!m&&m.left>=0&&m.right<=390&&m.top>=0&&m.bottom<=780&&document.documentElement.scrollWidth<=390})()`));
});
