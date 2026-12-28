// Buttons, charts, tabs, dialogs, saves that fail, and what Drive asks without opening a file. node web/sheets/tests/parts.mjs
import { cells, live, sleep } from './live.mjs';

await live('parts', 7555, async (w) => {
  const p = await w.window('sheets/'), s = cells(p), { V } = s, S = 'page.now.program.sheet';
  await w.until('it opens', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)'));
  const answer = (sel, v) => p.js(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));})()`);

  // Buttons
  await s.go('B6');
  for (const [b, k] of [['Bold', 'bold'], ['Italic', 'italic'], ['Strike', 'strike'], ['Wrap', 'wrap']]) { await s.button(b); await sleep(20); w.same(b, (await s.look('B6'))[k], true); await s.button(b); await sleep(20); w.same(`${b} again`, (await s.look('B6'))[k], undefined); }
  await s.button('Text colour'); await sleep(60); await p.click('.als-popup .als-colours button:nth-of-type(9)').catch(async () => { await p.click('.als-popup button[style]'); }); await sleep(40); w.check('a colour', /^#[0-9a-f]{6}$/.test((await s.look('B6')).color), await s.look('B6'));
  await p.key('Escape'); await s.button('Alignment'); await s.menu('Centre'); await sleep(30); w.same('in the middle', (await s.look('B6')).align, 'center');
  await s.button('Borders'); await sleep(60); await p.click('.als-popup button'); await sleep(40); w.check('borders', !!(await s.look('B6')).top && !!(await s.look('B6')).left, await s.look('B6')); await p.key('Escape');
  await s.button('Number format'); await s.menu('Percent'); await sleep(30); w.same('percent', (await s.look('B6')).format, '0.00%');
  await s.button('Number format'); await s.menu('Another'); await sleep(80); await answer('dialog[open] input[aria-label="Format in letters"]', '0.000 "kg"'); await p.key('Enter'); await sleep(150); w.same('a format of my own', await p.js(`Sheets.shownText(${V}.sheet,5,1)`), '4385.000 kg');
  await p.click(await s.at('B6')); for (let i = 0; i < 20; i++) await p.key('z', 2); w.same('all of it undone', [await s.look('B6'), await p.js(`${V}.undos.length`)], [{ format: '$#,##0' }, 0]);

  // Charts
  const chart = (what = 'v') => p.js(`(()=>{const l=[...${V}.sheet.charts],[k,v]=l[l.length-1];return ${what}})()`), n0 = await chart('l.length');
  await p.drag(await s.at('A4'), await s.at('B9')); await s.button('Chart'); await sleep(120); w.same('a chart of the selection', await p.js(`(()=>{const c=[...${V}.sheet.charts.values()].at(-1);return [${V}.sheet.charts.size,c.type,Sheets.areaName(c.range),c.title]})()`), [n0 + 1, 'line', 'A4:B9', 'Bread']);
  const box = () => p.js(`(()=>{const b=document.activeElement.closest('.als-chart').getBoundingClientRect();return [b.left,b.top,b.width,b.height]})()`), a = await box(), at0 = await chart('v.at');
  await p.drag([a[0] + a[2] / 2, a[1] + a[3] / 2], [a[0] + a[2] / 2 - 60, a[1] + a[3] / 2 + 40]); await sleep(80); const at1 = await chart('v.at'); w.same('moved', [at1.x - at0.x, at1.y - at0.y], [-60, 40]);
  const b = await box(); await p.drag([b[0] + b[2] - 3, b[1] + b[3] - 3], [b[0] + b[2] - 53, b[1] + b[3] - 33]); await sleep(80); const at2 = await chart('v.at'); w.same('smaller', [at2.w - at1.w, at2.h - at1.h], [-50, -30]);
  await p.key('ArrowRight'); await sleep(40); w.check('by key', (await chart('v.at.x')) > at2.x);
  await p.js(`document.activeElement.querySelector('.als-chart-more').click()`); await sleep(80); await p.click('.als-tiles button:nth-child(1)'); await answer('.als-side [data-k=title]', 'Mine'); await answer('.als-side [data-k=range]', 'A4:C9'); await sleep(80);
  w.same('another kind, title and cells', await p.js(`(()=>{const c=[...${V}.sheet.charts.values()].at(-1);return [c.type,c.title,Sheets.areaName(c.range)]})()`), ['column', 'Mine', 'A4:C9']); await p.shot('chart-edit'); await p.key('Escape');
  await p.click(await s.at('B6')); for (let i = 0; i < 12; i++) await p.key('z', 2); await sleep(60); w.same('and undone', await chart('l.length'), n0);

  // Tabs
  const names = () => p.js(`${V}.book.sheets.map((t)=>t.name)`), tab = (i) => `.als-tab:nth-child(${i})`;
  await p.click(tab(2), { times: 2 }); await sleep(60); await p.key('a', 2); await p.type('Money out'); await p.key('Enter'); await sleep(60); w.same('a new name', await names(), ['Sales', 'Money out', 'Oven loan']);
  await p.click(tab(1)); await sleep(30); w.check('formulas follow', (await s.text('G5')).includes("'Money out'!"), await s.text('G5'));
  await p.click(tab(2), { button: 'right' }); await s.menu('Duplicate'); await sleep(80); w.same('twice', await names(), ['Sales', 'Money out', 'Money out copy', 'Oven loan']);
  const m = await p.pos(tab(3)), f = await p.pos(tab(1)); await p.drag(m, [f[0] - 30, f[1]]); await sleep(80); w.same('dragged to the front', await names(), ['Money out copy', 'Sales', 'Money out', 'Oven loan']);
  await p.click(tab(1), { button: 'right' }); await s.menu('Delete'); await sleep(80); w.same('deleted', (await names()).length, 3);
  await p.click(tab(1)); await p.click(await s.at('B6')); for (let i = 0; i < 6; i++) await p.key('z', 2); await sleep(60); w.same('and undone', await names(), ['Sales', 'Costs', 'Oven loan']);

  // Sorting by two columns, and names
  await s.fresh(); await s.go('A1'); await s.paste(null, 'k\tn\nb\t1\na\t2\nb\t0\na\t1'); await sleep(40); await p.drag(await s.at('A1'), await s.at('B5')); await p.click(await s.at('A2'), { button: 'right' }); await sleep(60);
  await p.js(`${S}.sorting()`); await sleep(60); await p.js(`[...document.querySelectorAll('dialog[open] button')].find((b)=>/^Then/.test(b.textContent)).click()`); await p.js(`(()=>{const l=document.querySelectorAll('.als-sorts select');l[2].value='1';l[3].value='1'})()`); await p.js(`[...document.querySelectorAll('dialog[open] button')].find((b)=>b.textContent==='Sort').click()`); await sleep(80);
  w.same('sorted by two columns', await p.js(`(()=>{const v=${V};return [0,1,2,3,4].map((r)=>v.book.read(v.sheet,r,0)+v.book.read(v.sheet,r,1)).join(' ')})()`), 'kn a2 a1 b1 b0');

  // A save that doesn't work
  await p.js(`(()=>{window.tries=0;window.good=null;page.now.program.close();const f={name:'x',read:async()=>Sheets.blank(),save:async(b)=>{window.tries++;if(window.tries<3)throw new Error('no room');window.good=b}};window.bad=Sheets.open(document.querySelector('.als-holder'),f,{});return bad.ready})()`); await sleep(120);
  const B = 'bad.sheet.view', bs = cells(p, B); await p.click(await bs.at('A1')); await p.type('keep me'); await p.key('Enter'); await sleep(900); w.same('it failed and is still there', await p.js(`[tries,${B}.unsaved,${B}.book.read(${B}.sheet,0,0)]`), [1, true, 'keep me']); await p.shot('not-saved');
  w.check('and it says so', /sav/i.test(await p.js(`document.body.innerText`)), await p.js(`document.body.innerText.slice(0,300)`));
  const shut = await p.js(`bad.close().then(()=>'closed',(e)=>'refused: '+e.message)`); w.check('closing with something unsaved is refused', shut.startsWith('refused'), shut); w.check('and the sheet is still there', await p.js(`!!document.querySelector('.als')`));
  w.same('the next time it works', await p.js(`bad.close().then(()=>[new TextDecoder().decode(good).includes('keep me'),!document.querySelector('.als')])`), [true, true]);

  // Without opening it
  w.same('a preview', await p.js(`(()=>{const e=Sheets.preview(Sheets.sample());return [e.rows[0][0],e.rows.length>5]})()`), ['The corner bakery', true]); w.check('text to look through', await p.js(`(()=>{const t=Sheets.text(Sheets.sample());return t.includes('Coffee')&&t.includes('December')})()`));
  await p.c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await p.js(`page.show(Sheets.sample(),'Still')`); await sleep(150); await s.button('Number format'); w.same('nothing moves if you don’t want it to', await p.js(`document.getAnimations().length`), 0);
});
