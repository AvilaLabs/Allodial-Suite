// What happens around an open file: somebody else saves it, it is large, old, damaged or full of traps. node web/sheets/tests/open.mjs
import { cells, live, sleep } from './live.mjs';

await live('open', 7552, async (w) => {
  const p = await w.window('sheets/'), s = cells(p), { V } = s;
  await w.until('it opens', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)'));

  // The same file on two computers. What one saves is handed to the other.
  await p.js(`(()=>{
    const el=document.querySelector('.als-holder'),b=Sheets.Book.open(Sheets.blank()),t=b.sheets[0],steps=[];for(let r=0;r<200;r++)for(let c=0;c<5;c++)steps.push({t:'cell',s:t.id,r,c,e:c<4?r*10+c:Sheets.pack(Sheets.encode(b.parse('SUM(A'+(r+1)+':D'+(r+1)+')',t,r,4),t.id,r,4,b.places))});b.apply(steps);
    window.start=b.bytes();
    window.other=(base,f)=>{const o=Sheets.Book.open(base);f(o,o.sheets[0],(r,c,v)=>o.apply([{t:'cell',s:o.sheets[0].id,r:o.sheets[0].R.id(r),c:o.sheets[0].C.id(c),e:v}]));o.run();return o.bytes()};
  })()`);
  await s.fresh('window.start'); await p.js(`${V}.grid.scrollTo(0,1200)`); await sleep(50); await p.click(await s.at('B60')); await p.keys('half'); await p.js(`${V}.cell.caret(2)`);
  const before = await p.js(`(()=>{const g=${V}.grid;return [g.y-g.sheet.R.start(59),g.rowY(59)]})()`);
  await p.js(`page.now.program.changed(other(start,(o,t,set)=>{o.apply([{t:'insert',s:t.id,axis:'rows',ids:Sheets.between(t.R.slot(9),t.R.slot(10),5)}]);set(0,0,777)}))`); await sleep(80);
  w.same('what I am typing stays, five rows further down', await p.js(`(()=>{const v=${V};return [v.cell.text,v.editing.r,v.cell.box.selectionStart,document.activeElement===v.cell.box,v.at.r]})()`), ['half', 64, 2, true, 64]);
  w.same('at the same height on the screen', await p.js(`${V}.grid.rowY(64)`), before[1]);
  await p.key('End'); await p.key('Enter'); await sleep(40); w.same('both are there', await s.vals('A1 B65 E1 E65'), [777, 'half', 783, 590 + 592 + 593]);
  await p.js(`${V}.flush()`); w.same('and saved', await p.js(`(()=>{const b=Sheets.Book.open(page.now.file.bytes);return [b.read(b.sheets[0],0,0),b.read(b.sheets[0],64,1)]})()`), [777, 'half']);
  await p.key('z', 2); w.same('undo takes back only my own', await s.vals('A1 B65'), [777, 591]); await p.js(`${V}.flush()`);
  // Both type into one cell.
  await p.js(`window.base2=page.now.file.bytes`); await s.go('C70'); await p.type('mine'); await p.key('Enter'); await p.js(`page.now.program.changed(other(base2,(o,t,set)=>set(69,2,'theirs')))`); await sleep(80);
  const [v, x] = await p.js(`(()=>{const c=${V}.sheet.cell(69,2);return [c.v,c.x]})()`); w.same('one shows and the other is kept', [v, ...x].sort(), ['mine', 'theirs']);
  const [cx, cy] = await s.at('C70', 1, 0); await p.shot('clash-corner'); await p.click([cx - 3, cy + 3]); await sleep(60); w.same('the corner tells', await p.js(`document.querySelector('.als-clash strong').textContent`), x[0]); await p.shot('clash'); await s.button('Use it'); await sleep(50); w.same('and can be used', await p.js(`(()=>{const c=${V}.sheet.cell(69,2);return [c.v,c.x]})()`), [x[0], [v]]);
  // The cell is taken away while somebody types in it.
  await p.js(`${V}.flush()`); await s.go('D80'); await p.keys('lost'); await p.js(`page.now.program.changed(other(page.now.file.bytes,(o,t)=>o.apply([{t:'remove',s:t.id,axis:'rows',ids:[t.R.id(79)]}])))`); await sleep(80); w.check('it is said what was typed', (await p.js(`document.querySelector('.toast')?.textContent`) || '').includes('lost'));
  // The sheet is taken away.
  await p.js(`${V}.flush()`); await s.button('New sheet'); await p.js(`${V}.flush()`); await p.js(`page.now.program.changed(other(page.now.file.bytes,(o)=>o.apply([{t:'sheet',id:o.sheets[1].id,doc:null}])))`); await sleep(80); w.same('the other sheet shows', await p.js(`[${V}.sheet.name,document.querySelectorAll('.als-tab').length]`), ['Sheet 1', 1]);

  // How fast it is with 100,000 cells
  const big = (extra) => `(()=>{const b=Sheets.Book.open(Sheets.blank()),t=b.sheets[0],steps=[];${extra}b.apply(steps);return b.bytes()})()`;
  await p.js(`window.big=${big(`for(let r=0;r<10000;r++)for(let c=0;c<10;c++){if(c<4)steps.push({t:'cell',s:t.id,r,c,e:(r*7+c)%1000});else{const f=b.parse(['A1+B1','C1*2','IF(D1>500,"high","low")','E1-F1','ROUND(H1/3,2)','SUM(A1:D1)'][c-4],t,0,0),g=Sheets.fit(b.parse(['A'+(r+1)+'+B'+(r+1),'C'+(r+1)+'*2','IF(D'+(r+1)+'>500,"high","low")','E'+(r+1)+'-F'+(r+1),'ROUND(H'+(r+1)+'/3,2)','SUM(A'+(r+1)+':D'+(r+1)+')'][c-4],t,r,c),r,c,b.formulas);steps.push({t:'cell',s:t.id,r,c,e:Sheets.encode(g,t.id,r,c,b.places),f:g})}}`)}`);
  const t1 = await p.js(`(async()=>{const t=performance.now();await page.show(window.big,'Large');const a=performance.now()-t;while(${V}.busy)await new Promise((r)=>setTimeout(r,1));await new Promise((r)=>requestAnimationFrame(()=>setTimeout(r)));return [a,performance.now()-t]})()`);
  w.say(`100,000 cells, 60,000 of them formulas: seen after ${Math.round(t1[0])} ms, all worked out after ${Math.round(t1[1])} ms`); w.check('100,000 cells open soon', t1[1] < 4000, t1);
  const edit = await p.js(`(async()=>{const v=${V};const b=v.book,l=[];b.apply([{t:'cell',s:v.sheet.id,r:0,c:11,e:1}]);const st=[];for(let r=0;r<10000;r++){const f=Sheets.fit(b.parse('$L$1+A'+(r+1),v.sheet,r,12),r,12,b.formulas);st.push({t:'cell',s:v.sheet.id,r,c:12,e:Sheets.encode(f,v.sheet.id,r,12,b.places),f})}b.apply(st);b.run();v.pick(0,11);for(let i=0;i<9;i++){v.pick(0,11);const t=performance.now();v.cell.box.value=String(i+5);v.cell.box.dispatchEvent(new InputEvent('input'));v.commit();while(v.busy)await new Promise((r)=>setTimeout(r,0));v.grid.draw();l.push(performance.now()-t);await new Promise((r)=>setTimeout(r,30))}return l.sort((a,b)=>a-b).map(Math.round).concat(b.read(v.sheet,9999,12))})()`);
  w.say(`an edit with 10,000 dependants, from the key to the drawing: ${edit.slice(0, -1).join(', ')} ms`); w.check('it is quick', edit[4] < 250, edit); w.same('and right', edit.at(-1), (9999 * 7) % 1000 + 13);
  const scroll = await p.js(`(async()=>{const g=${V}.grid,l=[];for(let i=0;i<120;i++){g.y+=37;const t=performance.now();g.draw();l.push(performance.now()-t);}l.sort((a,b)=>a-b);return [l[60],l[114]]})()`);
  w.say(`drawing one screen while scrolling: ${scroll.map((x) => x.toFixed(1)).join(' ms, and at worst ')} ms`); w.check('scrolling is smooth', scroll[0] < 16, scroll);
  const end = await p.js(`(async()=>{const v=${V};v.pick(1048575,0);await new Promise((r)=>setTimeout(r,80));const b=v.grid.box(v.range),a=[v.at.r,b.y+b.h<=v.grid.h+2,v.grid.scroller.scrollTop>1e6];const y=v.grid.y;v.grid.scroller.scrollTop-=100;await new Promise((r)=>setTimeout(r,250));a.push(Math.round(y-v.grid.y));return a})()`); w.same('the last of a million rows, and the wheel moves by its own steps there', end, [1048575, true, true, 100]);

  // An old version can be looked at and not changed.
  await p.js(`(()=>{window.kept=0;const f={name:'Old',readonly:true,read:async()=>Sheets.sample(),save:async()=>{window.kept++}};page.now.program.close();window.old=Sheets.open(document.querySelector('.als-holder'),f,{});return old.ready})()`); await sleep(100);
  const O = 'old.sheet.view', so = cells(p, O); await p.click(await so.at('B6')); await p.type('9'); await p.key('Enter'); await p.key('Delete'); await p.key('b', 2); await sleep(700); w.same('nothing changes', await p.js(`[${O}.book.read(${O}.sheet,5,1),kept,document.querySelectorAll('.als-tools').length]`), [4385, 0, 0]); await p.shot('readonly');
  await p.js('old.close()');

  // Damaged files
  for (const [n, b] of [['not one', `new TextEncoder().encode('hello')`], ['cut off', `start.slice(0,start.length-300)`], ['empty', 'new Uint8Array(3)']]) { await p.js(`window.old=Sheets.open(document.querySelector('.als-holder'),{name:'x',read:async()=>${b},save:async()=>{}},{});old.ready`); w.check(`${n}: ` + await p.js(`document.querySelector('.als-broken').textContent`), true); await p.js(`old.changed(start).then(()=>old.close())`); }

  // Traps in a file
  await p.js(`(()=>{const T='<img src=x onerror="window.hit=1">',b=Sheets.Book.open(Sheets.blank()),t=b.sheets[0];b.apply([{t:'cell',s:t.id,r:0,c:0,e:Sheets.pack(T,'',T,[T+2])},{t:'cell',s:t.id,r:1,c:0,e:3},{t:'prop',s:t.id,what:'name',v:T},{t:'name',id:'x',v:['x','=1']},{t:'prop',s:t.id,what:'chart',id:'c',v:{type:'column',title:T,range:b.rangeOut(t,{r1:0,c1:0,r2:1,c2:0}),at:{x:1e99,y:'a',w:-5,h:1e9}}},{t:'prop',s:t.id,what:'filter',v:{range:b.rangeOut(t,{r1:0,c1:0,r2:1,c2:1}),columns:{}}}]);window.trap=b.bytes()})()`);
  await s.fresh('window.trap'); await sleep(60); await p.click(await s.at('A1', 0.3)); await p.js(`${V}.told('note')`); await sleep(30); await p.key('Escape'); await p.js(`${V}.told('clash',{r1:0,c1:0})`); await sleep(30); await p.key('Escape'); await p.js(`${V}.told('filter',{x:1,y:1,r:0,c:0})`); await sleep(100); await p.key('Escape');
  w.same('markup in a file is only words', await p.js(`[window.hit,document.querySelectorAll('img').length]`), [null, 0].map((x, i) => (i ? x : undefined)));

  // Inside of a dialog, as Drive opens it
  await p.js(`(()=>{page.now.program.close();const d=document.createElement('dialog');d.className='viewer';d.id='box';const e=document.createElement('div');e.style.gridRow='1/-1';d.append(e);document.body.append(d);d.showModal();window.old=Sheets.open(e,{name:'x',read:async()=>Sheets.sample(),save:async()=>{}},{});return old.ready})()`); await sleep(150);
  await s.button('Number format'); await sleep(50); w.check('menus lie over it', await p.js(`(()=>{const m=document.querySelector('.als-menu button:nth-child(5)'),r=m.getBoundingClientRect();return m.contains(document.elementFromPoint(r.left+20,r.top+8))})()`)); await p.shot('dialog'); await p.key('Escape'); await sleep(30);
  await p.click(await so.at('B6')); await p.keys('12'); await p.key('Escape'); await sleep(80); w.same('Escape in a cell doesn’t close the dialog', await p.js(`[document.getElementById('box').open,${O}.editing]`), [true, null]);
});
