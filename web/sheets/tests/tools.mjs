// The panels, tables, pivot tables, rules, lists, guards, comments, filter views, templates, the import preview and printing, by hand.
import { live, cells, sleep } from './live.mjs';
await live('tools', 7611, async (w) => {
  const p = await w.window(), s = cells(p), { V } = s, S = 'page.now.program.sheet';
  await sleep(300); await p.js('page.shown');
  const box = (sel, v) => p.js(`(()=>{const i=document.querySelector(${JSON.stringify(sel)});if(!i)throw new Error('not there: '+${JSON.stringify(sel)});if(i.type==='checkbox'){if(i.checked!==${JSON.stringify(v)})i.click();return}i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const click = (sel) => p.js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw new Error('not there: '+${JSON.stringify(sel)});e.click()})()`), say = (text, where = 'dialog[open] button') => p.js(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(where)})].find((b)=>b.textContent.trim().startsWith(${JSON.stringify(text)}));if(!e)throw new Error('no '+${JSON.stringify(text)});e.click()})()`);
  const things = (k) => p.js(`[...${V}.sheet.things.${k}.values()].map((x)=>({...${V}.book.writeThing(${V}.sheet,x),on:x.on.map(Sheets.areaName)}))`), shown = (n) => p.js(`(()=>{const m=/^([A-Z]+)(\\d+)$/.exec('${n}');return Sheets.shownText(${V}.sheet,m[2]-1,Sheets.colIndex(m[1]))})()`);
  const undone = async () => { for (let i = 0; i < 60 && (await p.js(`${V}.undos.length`)); i++) await p.key('z', 2); return p.js(`JSON.stringify([...${V}.sheet.things.rules,...${V}.sheet.things.tables,...${V}.sheet.things.checks])`); };
  const rows = 'Name\tKind\tCost\nTea\tDrink\t3\nCake\tFood\t5\nMilk\tDrink\t2\nPie\tFood\t7';

  // The palette
  await s.fresh(); await s.go('A1'); await s.paste(null, rows); await sleep(500); await p.drag(await s.at('A1'), await s.at('C5')); await p.key('/', 2); await sleep(80);
  w.check('the palette opens', await p.js(`!!document.querySelector('.als-palette[open]')`)); await p.type('bold'); await sleep(40); await p.key('Enter'); await sleep(60); w.same('and does it', (await s.look('B2')).bold, true); await p.key('z', 2);
  await p.key('/', 2); await sleep(60); await p.type('c4'); await p.key('Enter'); await sleep(60); w.same('and goes to a cell', await s.sel(), 'C4 C4');
  const all = await p.js(`(()=>{const bad=[],l=${S}.commands();for(const c of l)if(typeof c[1]!=='function'||!c[0])bad.push(c[0]);return [l.length>60,bad,new Set(l.map((c)=>c[0])).size===l.length]})()`); w.same('every command can be done, and is there once', all, [true, [], true]);

  // A table: it grows, its columns have names, totals, and undo
  await s.go('A1'); await p.key('t', 2); await sleep(120); const made = await things('tables'); w.same('a table of what is around', made.map((t) => t.on), [['A1:C5']]);
  const T = made[0].name; await s.go('E1'); await p.type(`=SUM(${T}[Cost])`); await p.key('Enter'); w.same('its column by name', await s.val('E1'), 17);
  await s.go('A6'); await p.type('Jam'); await p.key('Tab'); await p.type('Food'); await p.key('Tab'); await p.type('4'); await p.key('Enter'); await sleep(60);
  w.same('it grows below, and the sum with it', [(await things('tables'))[0].on, await s.val('E1')], [['A1:C6'], 21]);
  await s.go('D2'); await p.key('ArrowLeft'); await p.js(`${S}.tablePanel()`); await sleep(60); await box('[data-k=total]', true); await sleep(80);
  w.same('a row with totals', [(await things('tables'))[0].on, await s.val('A7'), await s.val('C7'), await s.val('E1')], [['A1:C7'], 'Total', 21, 21]);
  await box('.als-side [data-k=total2]', '101'); await sleep(60); w.same('another total', [await s.val('C7'), await s.text('C7')], [4.2, await s.text('C7')]);
  await box('.als-side [data-k=name]', 'Food'); await sleep(60); w.same('a new name goes into the formulas', [await s.text('E1'), await s.val('E1')], ['=SUM(Food[Cost])', 21]);
  await click('.als-side [data-k=row]'); await sleep(80); w.same('one more row above the totals', (await things('tables'))[0].on, ['A1:C8']); await p.key('Escape');
  const hx = await p.js(`(()=>{const g=${V}.grid,b=g.buttons.find((x)=>x.c===1),o=g.el.getBoundingClientRect();return [o.left+b.x+9,o.top+b.y+9]})()`); await p.click(hx); await sleep(60); await p.js(`[...document.querySelectorAll('.als-values label')].find((l)=>l.textContent.startsWith('Drink')).click()`); await p.click('.als-filter .solid'); await sleep(60);
  w.same('filtered by its heading', await p.js(`[1,2,3,4].map((r)=>${V}.sheet.hidden(r))`), [2, 0, 2, 0]);
  await p.click(await s.at('A1')); w.same('all undone', JSON.parse(await undone()), []); w.same('to nothing at all', await p.js(`${V}.sheet.used()`), [0, 0]);

  // Rules
  await s.fresh(); await s.go('A1'); await s.paste(null, rows); await p.drag(await s.at('C2'), await s.at('C5')); await p.js(`${S}.rules()`); await sleep(60);
  for (const k of ['Value', 'Scale', 'Bars', 'Icons', 'Top 10', 'Twice']) { await say(k, '.als-side .als-tile'); await sleep(50); await p.click('.als-side [data-k=back]').catch(() => p.js(`${S}.rules()`)); await sleep(40); }
  w.same('six rules', (await things('rules')).map((r) => r.on[0]), Array(6).fill('C2:C5')); await p.shot('rules');
  await p.click(await s.at('C2')); await p.key('c', 2); await s.copy(); await p.drag(await s.at('E2'), await s.at('E3')); await p.js(`document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:(()=>{const d=new DataTransfer();d.setData('text/html',window.got[0]);d.setData('text/plain',window.got[1]);return d})(),bubbles:true,cancelable:true}))`); await sleep(60);
  w.check('a copied cell takes its rules along', (await things('rules')).every((r) => r.on.join().includes('E2:E3')), await things('rules'));
  w.same('undone', JSON.parse(await undone()), []);

  // Things go where their cells go
  await s.fresh(); await s.go('A1'); await s.paste(null, rows); await sleep(450); await s.go('A2'); await p.key('t', 2); await sleep(100); const sum = `=SUM(${(await things('tables'))[0].name}[Cost])`; await s.go('F9'); await p.type(sum); await p.key('Enter');
  await p.js(`(()=>{const v=${V};v.move(v.sheet,{r1:0,c1:0,r2:4,c2:2},v.sheet,9,1)})()`); await sleep(60); w.same('a table that is moved', [(await things('tables'))[0].on, await s.val('F9'), await s.val('D11')], [['B10:D14'], 17, 3]); await p.key('z', 2); await sleep(40); w.same('and back', [(await things('tables'))[0].on, await s.val('F9')], [['A1:C5'], 17]);
  await s.fresh(); await s.put('A1', ['1', '2', '3']); await p.js(`(()=>{const v=${V};v.setThing('rules','r1',{type:'cell',op:'>',a:'=B1',look:{bold:true},on:[v.book.rangeOut(v.sheet,{r1:0,c1:0,r2:2,c2:0})]});v.fill({r1:0,c1:0,r2:2,c2:0},{r1:0,c1:0,r2:7,c2:0})})()`); await sleep(60);
  w.same('a rule grows with a fill', [(await things('rules')).map((r) => r.on), await s.vals('A7 A8')], [[['A1:A8']], [7, 8]]);
  await p.click(await s.head('2'), { button: 'right' }); await s.menu('Insert row above'); await sleep(60); w.same('and with a new row', (await things('rules')).map((r) => r.on), [['A1:A9']]);

  // Data validation
  await s.fresh(); await s.go('B2'); await p.js(`${S}.newCheck({type:'list',items:['Yes','No','Maybe']})`); await sleep(60); await p.js(`${V}.cell.focus()`); await p.key('ArrowDown', 1); await sleep(80); w.check('a list opens', await p.js(`!!document.querySelector('.als-choose')`)); await p.key('ArrowDown'); await p.key('Enter'); await sleep(60); w.check('and gives its value', ['Yes', 'No'].includes(await s.val('B2')), await s.val('B2'));
  await s.go('B2'); await p.type('Perhaps'); await p.key('Enter'); await sleep(60); w.check('something else is not taken', await p.js(`!!${V}.editing||${V}.book.read(${V}.sheet,1,1)!=='Perhaps'`)); await p.shot('refused'); await p.key('Escape'); await p.key('Escape');
  await s.go('D2'); await p.js(`${S}.newCheck({type:'box'});${V}.cell.focus()`); await sleep(60); await p.key(' '); await sleep(40); w.same('a tick by key', await s.val('D2'), true); await p.key(' '); await sleep(40); w.same('and off', await s.val('D2'), false);
  await s.go('F2'); await p.js(`${S}.newCheck({type:'date'})`); await sleep(60); await p.js(`${V}.cell.focus()`); await p.key('ArrowDown', 1); await sleep(80); w.check('a calendar', await p.js(`!!document.querySelector('.als-calendar')`)); await p.key('Enter'); await sleep(60); w.check('today', (await s.val('F2')) === (await p.js(`Math.floor(Sheets.nowSerial())`)), await s.val('F2'));

  // Guards
  await s.fresh(); await s.put('A1', ['1', '2']); await s.go('A1'); await p.js(`${S}.guards()`); await sleep(60); await click('.als-side [data-k=new]'); await sleep(60);
  await s.go('A1'); await p.type('9'); await p.key('Enter'); await sleep(80); await say('Leave them'); await sleep(60); w.same('a guarded cell stays', await s.val('A1'), 1); await p.key('Escape'); await p.key('Escape'); await s.go('A1'); await p.type('9'); await p.key('Enter'); await sleep(80); await say('Change them'); await sleep(80); w.same('unless you mean it', await s.val('A1'), 9);
  await s.go('A2'); await p.type('5'); await p.key('Enter'); await sleep(60); w.same('others are free', await s.val('A2'), 5);

  // Comments
  await s.go('A2'); await p.key('m', 3); await sleep(80); await p.type('Is this <b>right</b>?'); await click('.als-talks .solid'); await sleep(80); await s.go('A2'); await p.key('m', 3); await sleep(80); await p.type('Yes'); await sleep(30); await click('.als-talks .solid'); await sleep(80);
  const said = await p.js(`(()=>{const x=[...${V}.sheet.things.talks.values()][0];return [x.text,Sheets.replies(x).map((r)=>r[3])]})()`); w.same('a comment and a reply', said, ['Is this <b>right</b>?', ['Yes']]); w.same('nothing in it runs', await p.js(`document.querySelectorAll('.als-talks b, .als-tip b').length`), 0); await p.key('Escape');
  await p.click(await s.head('1'), { button: 'right' }); await s.menu('Insert row above'); await sleep(60); w.same('it follows its cell', await p.js(`Sheets.talks(${V}.sheet).map(([,,r,c])=>[r,c])`), [[2, 0]]);

  // A view of my own
  await s.fresh(); await s.go('A1'); await s.paste(null, rows); await s.go('A1'); await p.js(`${S}.newView()`); await sleep(80); const vb = await p.js(`(()=>{const g=${V}.grid,b=g.buttons.find((x)=>x.c===1),o=g.el.getBoundingClientRect();return [o.left+b.x+9,o.top+b.y+9]})()`); await p.click(vb); await sleep(60);
  await p.js(`[...document.querySelectorAll('.als-values label')].find((l)=>l.textContent.startsWith('Food')).click()`); await p.click('.als-filter .solid'); await sleep(60); w.same('filtered here', await p.js(`[1,2,3,4].map((r)=>!!${V}.sheet.hidden(r))`), [false, true, false, true]);
  w.same('and for no one else', await p.js(`(()=>{const b=Sheets.Book.open(${V}.book.bytes?${V}.book.bytes():Sheets.write(${V}.book));const t=b.sheets[0];return [1,2,3,4].map((r)=>!!t.hidden(r))})()`).catch((e) => String(e).slice(0, 200)), [false, false, false, false]);
  await say('Leave', '.als-strip button'); await sleep(60); w.same('all there again', await p.js(`[1,2,3,4].map((r)=>!!${V}.sheet.hidden(r))`), [false, false, false, false]);

  // A pivot table, by dragging
  await p.drag(await s.at('A1'), await s.at('C5')); await p.js(`${S}.newPivot()`); await sleep(150); const first = await s.text('A1'); w.check('a pivot table', /^=PIVOT\(/.test(first), first);
  await p.js(`for(const k of ['rows','cols','values','filters'])0`); await p.drag('.als-side [data-k="field:Kind"]', '.als-side [data-zone=cols]'); await sleep(300); await p.drag('.als-side [data-k="field:Name"]', '.als-side [data-zone=rows]'); await sleep(300);
  w.check('two fields dragged', /Kind/.test((await s.text('A1')).split(',')[2] || ''), await s.text('A1')); const total = await p.js(`(()=>{const v=${V},[h,w]=v.sheet.used();return v.book.read(v.sheet,h-1,w-1)})()`); w.same('the total of everything', total, 17); await p.shot('pivot');
  await p.js(`${V}.go(${V}.book.sheets[0])`); await s.go('C2'); await p.type('13'); await p.key('Enter'); await p.js(`${V}.go(${V}.book.sheets[1])`); await sleep(80); w.same('it follows its data', await p.js(`(()=>{const v=${V};v.book.run();const [h,w]=v.sheet.used();return v.book.read(v.sheet,h-1,w-1)})()`), 27);

  // Tools for data
  await s.fresh(); await s.go('A1'); await s.paste(null, 'Ada Lovelace\nAlan Turing\nGrace Hopper'); await p.drag(await s.at('A1'), await s.at('A3')); await p.js(`${S}.splitting()`); await sleep(60); await say('Split'); await sleep(60); w.same('split into columns', await s.vals('A1 B1 A3 B3'), ['Ada', 'Lovelace', 'Grace', 'Hopper']);
  await s.fresh(); await s.go('A1'); await s.paste(null, 'n\tk\na\t1\nb\t2\nA\t1\na\t1'); await p.drag(await s.at('A1'), await s.at('B5')); await p.js(`${S}.duplicates()`); await sleep(60); await say('Remove them'); await sleep(60); w.same('duplicates out', await p.js(`(()=>{const v=${V};return [0,1,2,3].map((r)=>v.book.read(v.sheet,r,0))})()`), ['n', 'a', 'b', null]);
  await s.fresh(); await s.put('A1', ['abc-12', 'def-7', 'x']); await p.key('h', 2); await sleep(60); await box('.als-find input', '([a-z]+)-(\\d+)'); await p.js(`[...document.querySelectorAll('.als-find label')].find((l)=>l.textContent==='Pattern').click()`); await box('.als-find input[aria-label^="Replace"], .als-find input:nth-of-type(2)', '$2 $1').catch(() => {}); await p.shot('pattern');
  await p.js(`(()=>{const f=${S}.finding;f.by.value='$2 $1';${S}.look(false)})()`); await say('All', '.als-find button').catch(() => say('Replace all', '.als-find button')); await sleep(80); w.same('replaced by a pattern', await s.vals('A1 A2 A3'), ['12 abc', '7 def', 'x']); await p.key('Escape');

  await s.fresh(); await s.go('A1'); await s.paste(null, `A title\n\n${rows}`); await p.js(`${V}.freeze(3,0)`); await sleep(450); await s.go('B5'); await p.js(`${S}.sorting()`); await sleep(60); w.same('sorting knows the headings', await p.js(`[document.querySelector('dialog[open] input').checked,document.querySelector('.als-sorts select').selectedOptions[0].textContent]`), [true, 'Name']); await say('Sort'); await sleep(60); w.same('and leaves them on top', await s.vals('A1 A3 A4 A5 A6 A7 C4'), ['A title', 'Name', 'Cake', 'Milk', 'Pie', 'Tea', 5]);

  // Filling, and changing how
  await s.fresh(); await s.put('A1', ['1', '2']); await p.drag(await s.at('A1'), await s.at('A2')); const hd = await p.js(`(()=>{const v=${V},b=v.grid.box(v.range),o=v.grid.el.getBoundingClientRect();return [o.left+b.x+b.w,o.top+b.y+b.h]})()`); await p.drag(hd, await s.at('A5')); await sleep(80); w.same('a series', await s.vals('A3 A4 A5'), [3, 4, 5]);
  await p.click('.als-filled'); await sleep(60); await s.menu('Switch between copy and fill series'); await sleep(80); w.same('copied instead', await s.vals('A3 A4 A5'), [1, 2, 1]);

  // What is wrong, and mending it
  await s.fresh(); await s.put('A1', ['4', '0', '=A1/A2', '=SUMM(A1:A2)']); await s.go('A3'); await sleep(40); w.check('the bar asks what is wrong', await p.js(`/What is wrong/.test(document.querySelector('.als-context').textContent)`)); await p.click('.als-context button'); await sleep(60); await say('Show 0', '.als-explain button'); await sleep(60); w.same('mended', [await s.val('A3'), await s.text('A3')], [0, '=IFERROR(A1/A2,0)']);
  await s.go('A4'); await p.js(`${S}.explain()`); await sleep(60); const help = await p.js(`document.querySelector('.als-explain').textContent`); w.check('a name spelled wrong', /SUM\b/.test(help), help); await p.key('Escape');
  await s.go('C1'); await p.type('=C2'); await p.key('Enter'); await p.type('=C1'); await p.key('Enter'); await sleep(80); w.same('circles are told', await p.js(`document.querySelector('.als-state').textContent`), 'Circular formulas'); await p.click('.als-state'); await sleep(80); w.check('and shown', await p.js(`/C1/.test(document.querySelector('.als-popup')?.textContent||'')`), await p.js(`document.querySelector('.als-popup')?.textContent`)); await p.key('Escape');

  // The wheel over a chart scrolls the sheet and leaves the chart alone
  await s.fresh('Sheets.sample()'); const drawn = () => p.js(`document.querySelector('.als-chart svg').innerHTML`), pic = await drawn(), over = await p.pos('.als-chart'); await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: over[0], y: over[1], deltaX: 0, deltaY: 240 }); await sleep(300);
  w.check('the wheel over a chart scrolls the sheet', (await p.js(`${V}.grid.y`)) > 0, await p.js(`${V}.grid.y`)); w.check('and not the chart', (await drawn()) === pic);

  // Every command there is, on a full sheet, on an empty one and on one that can only be read: nothing may break
  for (const [name, bytes] of [['sample', 'Sheets.sample()'], ['blank', 'Sheets.blank()'], ['project', 'Sheets.TEMPLATES[2].make()']]) {
    await s.fresh(bytes); const broken = await p.js(`(async()=>{const bad=[];window.print=()=>{};HTMLInputElement.prototype.click=function(){if(this.type!=='file')HTMLElement.prototype.click.call(this)};const n=${S}.commands().length;for(let i=0;i<n;i++){const c=${S}.commands()[i];if(!c)continue;${V}.choose({r1:4,c1:1,r2:7,c2:3});try{c[1]();await new Promise((r)=>setTimeout(r,8))}catch(e){bad.push(c[0]+': '+e.message)}for(const d of document.querySelectorAll('dialog[open]'))d.close();Sheets.ui.closePopup();if(${V}.editing)${V}.cancel?.()}return bad})()`);
    w.same(`every command on ${name}`, broken, []); await p.js(`delete HTMLInputElement.prototype.click`);
  }

  // Templates, text files and paper
  for (const i of [0, 1, 2, 3]) { await p.js(`page.show(Sheets.TEMPLATES[${i}].make(),Sheets.TEMPLATES[${i}].name)`); await sleep(120); const bad = await p.js(`(()=>{const b=${V}.book;b.run();const l=[];for(const t of b.sheets)t.each((x)=>{if(Sheets.isErr(x.val)||x.f?.wrong)l.push(t.name+Sheets.cellName(x.r,x.c))});return l})()`); w.same('a template without errors', bad, []); await p.key('p', 2); await sleep(150); w.check('and its pages', await p.js(`!!document.querySelector('.als-print-box svg.als-paper text')`)); await p.key('Escape'); await sleep(40); }
  await p.js(`page.show(Sheets.sample(),'Paper')`); await sleep(100); w.same('pages', await p.js(`(()=>{const v=${V},L=Sheets.printLayout(v,v.sheet);return [L.pages.length>=1,Sheets.printPage(v,L,0).querySelectorAll('text').length>60]})()`), [true, true]);
  await p.js(`void (window.asked=Sheets.askCsv(new TextEncoder().encode('Code;Price\\n007;1,50\\n12345678901234567890;2,25\\n'),'a.csv'))`); await sleep(100); await p.shot('csv'); await p.js(`document.querySelector('dialog[open] .solid').click()`); w.same('zeros and long numbers stay', await p.js(`asked.then(async (o)=>{const b=Sheets.Book.open(await Sheets.readCsv(new TextEncoder().encode('Code;Price\\n007;1,50\\n12345678901234567890;2,25\\n'),'a.csv',o)),t=b.sheets[0];return [b.read(t,1,0),b.read(t,2,0),b.read(t,1,1)]})`), ['007', '12345678901234567890', 1.5]);
  await s.fresh(); await sleep(60); w.check('an empty sheet offers a start', await p.js(`!!document.querySelector('.als-hello')`)); await s.go('A1'); await p.type('x'); await p.key('Enter'); await sleep(120); w.check('and stops when you type', await p.js(`!document.querySelector('.als-hello')`));
});
