// Docs on a phone: the bar above the keyboard, the panels from the lower edge, and what Back closes. The keyboard is a window that gets lower.
//   node web/docs/tests/touch.mjs
import { live, sleep } from './live.mjs';

await live('touch', 7470, async (w) => {
  const t = await w.window({ width: 412, height: 915, phone: true, load: false }), { check } = w, { js } = t;
  // The screen stays as large as it is when the keyboard takes some of the window.
  const phone = async (width, height) => { await t.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true, screenWidth: width, screenHeight: Math.max(height, width > height ? 412 : 915) }); await t.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await sleep(150); };
  await phone(412, 915); await t.load(); await phone(412, 915); // the browser forgets the screen when the first page comes
  const T = (type, at) => t.c('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const at = async (q) => { const a = Array.isArray(q) ? q : await js(`(()=>{const e=${q.startsWith('(') ? q : `[...document.querySelectorAll('.docs-hand button')].find(e=>e.getClientRects().length&&(e.getAttribute('aria-label')||e.textContent.trim())===${JSON.stringify(q)})`};if(!e)return null;e.closest('.docs-format,.docs-pop,dialog')&&e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); if (!a) throw new Error('not there: ' + q); return a; };
  const tap = async (q) => { const a = await at(q); await T('touchStart', a); await sleep(20); await T('touchEnd'); await sleep(280); };
  const pull = async (a, b) => { await T('touchStart', a); for (let i = 1; i <= 8; i++) { await T('touchMove', [a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8]); await sleep(16); } await T('touchEnd'); await sleep(350); };
  const back = () => js(`Docs.now().around.back()`), writes = () => js(`document.activeElement===Docs.now().edit&&Docs.now().edit.inputMode!=='none'`), there = (q) => js(`!!document.querySelector(${JSON.stringify(q)})`);
  // Everything that can be pressed right now and is less than 44 points wide or high. A link in the text is as high as its line.
  const small = (within) => js(`[...document.querySelectorAll('${within} :is(button,input,textarea)')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&!e.closest('.docs-pick,.docs-colours')&&(r.width<43.5||r.height<43.5)}).map(e=>(e.getAttribute('aria-label')||e.textContent)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height))`);
  const word = (n, from, to) => js(`(()=>{const e=Docs.now(),a=Docs.edit.places(e.doc).all[${n}];e.edit.focus();e.sel={a:{id:a.id,at:${from}},h:{id:a.id,at:${to}}};e.show()})()`);

  await t.open('# One\n\nThe quick brown fox jumps over the lazy dog.\n\n- [ ] Milk\n\n| a | b |\n| --- | --- |\n| c | d |\n\n' + 'More text, to have something to scroll through.\n\n'.repeat(40) + '## Two\n\nEnd');
  check('the page knows that it is a phone', await js(`document.documentElement.classList.contains('hand')`));
  for (const [x, y] of [[412, 915], [360, 640], [915, 412]]) {
    await phone(x, y);
    const l = await small('.docs-bar'); check(`all of the bar can be touched at ${x}`, !l.length, l);
    check(`and is on the screen at ${x}`, await js(`[...document.querySelectorAll('.docs-bar button')].filter(e=>e.offsetWidth).every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})&&document.documentElement.scrollWidth<=innerWidth`));
  }
  await phone(412, 915);

  // Reading doesn't bring the keyboard, and writing keeps it.
  await tap('More'); await tap('Headings'); await tap('Two'); check('a heading leads to its place', await js(`document.querySelector('.docs-scroll').scrollTop>300`) && !await there('.docs-side')); check('without the keyboard', !await writes());
  await js(`document.querySelector('.docs-scroll').scrollTop=0`); await sleep(100);
  await tap(await js(`(()=>{const r=document.querySelectorAll('.docs-edit .para')[1].getBoundingClientRect();return [r.left+60,r.top+10]})()`)); check('a finger on the text writes', await writes());
  await t.type('X'); check('and it arrives', (await t.lines())[1].includes('X')); await tap('Undo'); check('undo', !(await t.lines())[1].includes('X')); check('the keyboard stays with it', await writes());
  await js(`document.querySelector('.docs-scroll').scrollTop=1e7`); await sleep(200);
  await tap(await js(`(()=>{const a=[...document.querySelectorAll('.docs-edit .para')].at(-1).getBoundingClientRect(),s=document.querySelector('.docs-scroll').getBoundingClientRect();return [a.left+90,Math.min(a.bottom+60,s.bottom-6)]})()`));
  check('a finger under the text goes to its end', await js(`(()=>{const d=Docs.now(),p=Docs.edit.places(d.doc).all.filter((x)=>!x.story).at(-1),b=Docs.edit.blockAt(d.doc,p);return d.sel.h.id===p.id&&d.sel.h.at===b.runs.reduce((n,r)=>n+r.t.length,0)})()`), await js(`JSON.stringify(Docs.now().sel)`));
  await js(`Docs.now().go({id:Docs.edit.places(Docs.now().doc).all[20].id,at:0})`); await phone(412, 500);
  check('the line stays in sight when the keyboard comes', await js(`(()=>{const b=Docs.now().caretBox(),r=document.querySelector('.docs-scroll').getBoundingClientRect();return b.top>=r.top&&b.bottom<=r.bottom})()`));
  await phone(412, 915); await js(`document.querySelector('.docs-scroll').scrollTop=0`);

  // How it looks.
  await word(1, 4, 9); await tap('Bold'); check('bold', (await t.md()).includes('**quick**')); check('no second bar at the selection', !await there('.docs-mini'));
  await tap('How the text looks'); check('the keyboard makes room', await js(`Docs.now().edit.inputMode==='none'&&document.activeElement===Docs.now().edit`)); check('the text is still there', await js(`document.querySelector('.docs-scroll').clientHeight>300`));
  let l = await small('.docs-format'); check('all of it can be touched', !l.length, l); await t.shot('touch-text');
  await tap('Text colorUsual'); await tap('Red'); check('a color', await js(`Docs.now().now().color==='#b3261e'`)); check('the panel is still there', await there('.docs-format'));
  await tap('Larger'); check('larger', await js(`Docs.now().now().size===12`)); await tap('Paragraph'); await tap('Center'); check('in the middle', await js(`Docs.edit.get(Docs.now().doc,Docs.now().sel.h.id).a.align==='center'`)); await t.shot('touch-paragraph');
  check('Back closes it', await back() && !await there('.docs-format')); check('and the keyboard stays away', !await writes()); check('then there is nothing to close', !await back());

  // Panels.
  await word(1, 4, 9); await tap('Insert'); l = await small('.docs-pop'); check('the panel can be touched', !l.length, l); await t.shot('touch-insert'); check('at the lower edge', await js(`(()=>{const r=document.querySelector('.docs-pop').getBoundingClientRect();return Math.round(r.bottom)===innerHeight&&r.left===0&&r.width===innerWidth})()`));
  const [x, y] = await js(`(()=>{const r=document.querySelector('.docs-pop').getBoundingClientRect();return [r.left+200,r.top+30]})()`); await pull([x, y], [x, y + 260]); check('pulling it down closes it', !await there('.docs-pop')); check('and whoever wrote goes on', await writes());
  await tap('Insert'); await tap('Link'); await t.type('example.org'); await tap('Link'); check('a link', (await t.md()).includes('https://example.org'));
  await word(1, 0, 3); await tap('Insert'); await tap('Comment'); l = await small('.docs-sheetlet'); check('a comment', !l.length, l); await t.type('Why'); await tap('Comment'); check('is kept', await js(`Docs.now().doc.comments.size===1`)); while (await back());
  await tap('More'); l = await js(`[...document.querySelectorAll('.docs-pop button')].map(e=>e.textContent).join()`); check('nothing about keys', !/Keyboard|All commands|Ctrl/.test(l), l); check('and no keys beside it', !await js(`[...document.querySelectorAll('.docs-pop small')].some(e=>e.offsetWidth)`)); await back();

  // Finding.
  await tap('More'); await tap('Find and replace'); l = await small('.docs-find'); check('finding can be touched', !l.length, l); await t.type('text'); await sleep(100); check('it finds', /1 of 40/.test(await js(`document.querySelector('.docs-find').textContent`)), await js(`document.querySelector('.docs-find').textContent`)); check('the letters are large enough that no phone zooms', await js(`[...document.querySelectorAll('.docs-find input')].every(e=>parseFloat(getComputedStyle(e).fontSize)>=16)`)); check('Back closes it', await back() && !await there('.docs-find') && !await writes());

  // The writing mode.
  await tap('More'); await tap('Writing mode'); await sleep(700); await word(2, 0, 0); await t.type('Calm '); await sleep(300); check('the writing mode takes letters', await js(`/^Calm /.test(Docs.now().doc.blocks[2].text)||document.querySelector('.docs-edit').textContent.includes('Calm ')`)); await t.shot('touch-writing');
  check('Back leaves it', await back()); await sleep(500); check('and it is over', !await js(`Docs.now().root.dataset.write`)); await t.key('z', 2); await sleep(100);

  // A table, and what can be done in it.
  await js(`document.querySelector('.docs-scroll').scrollTop=0`); await sleep(100);
  await tap(`([...document.querySelectorAll('.docs-edit td')].find(e=>e.textContent==='c'))`); await tap('Table'); await tap('Row below'); check('a row more', await js(`document.querySelector('.docs-edit table').rows.length===3`)); check('no handles at it', !await js(`[...document.querySelectorAll('.docs-grip')].some(e=>e.offsetWidth)`));
  await word(1, 0, 0); await tap('Insert'); await tap('Table'); await tap(`(document.querySelectorAll('.docs-sizes b')[9])`); check('a table of the size that was touched', await js(`(()=>{const x=document.querySelector('.docs-edit table');return x.rows.length===2&&x.rows[0].cells.length===2})()`));
  await tap(await js(`(()=>{const e=[...document.querySelectorAll('.docs-edit .check')][0].getBoundingClientRect();return [e.left-6,e.top+12]})()`)); check('a finger beside the box ticks it', await js(`Docs.now().doc.blocks.some(b=>b.a?.done)`));

  // Nothing moves sideways, and on its side the text fits the window.
  await phone(915, 412); check('the text fits a phone on its side', await js(`Docs.now().flowing&&document.querySelector('.docs-scroll').scrollWidth<=innerWidth`)); await t.shot('touch-side');
  await tap('How the text looks'); check('some of the text is seen beside the panel', await js(`document.querySelector('.docs-scroll').clientHeight>80`)); await back(); await phone(412, 915);
  await t.look(true); await t.open(''); l = await small('.docs-starts'); check('the beginnings can be touched', !l.length, l); await t.shot('touch-empty'); await tap('Report'); await js(`document.querySelector('.docs-scroll').scrollTop=0`); check('contents', await js(`[...document.querySelectorAll('.docs-edit .toc a')].every(e=>e.offsetHeight===44)`));
  await js(`Docs.now().around.sheets()`); check('and on paper they are as they were', await js(`[...document.querySelectorAll('.docs-print .toc a')].every(e=>parseFloat(getComputedStyle(e).height)===24)`)); await js(`Docs.now().around.unprint()`);
});
