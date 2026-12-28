// Writing on slides: letters, lists, tables, links, copying between slides and from elsewhere, pictures and cropping.
import { live, CTRL, SHIFT, sleep } from './live.mjs';
const DECK = `(()=>{const F=Slides.format,X=Slides.edit;let d=F.make({});const a=X.newSlide(d,'content'),b={...X.newSlide(d,'blank'),objects:[F.object({id:'box',kind:'shape',box:[100,100,240,120],a:{form:'roundRect',fill:'a1'},text:F.text('Inside')}),F.object({id:'t',kind:'table',box:[100,300,480,100],a:{},table:X.newTable(3,3)})]};return X.insert(d,0,{...a,id:'one'},{...b,id:'two'})})()`;
live('text', 7702, async (w) => {
  const p = await w.window(), { check, until } = w, same = (a, b) => JSON.stringify(a) === JSON.stringify(b), body = () => p.get(`s.objects[1].text.map(q=>[F.plain([q])||F.docs.plain(q.runs),q.a.list||'',q.a.level||0])`), words = (id) => p.get(`F.wordsOf(o('${id}'))`), go = (id) => p.js(`Slides.now().go('${id}')`);
  const btn = async (name) => { await sleep(60); await p.click(`[data-do=${name}]`); await sleep(160); }, item = async (t) => { await p.click(p.button(t, '.sl-pop')); await sleep(80); };
  /** Copying without the real clipboard: the page's own events with a store of their own. */
  await p.js(`window.store=null;window.copyIt=(type)=>{const t=new DataTransfer();(document.activeElement||document.body).dispatchEvent(new ClipboardEvent(type,{clipboardData:t,bubbles:true,cancelable:true}));store=t;return [...t.types]};window.pasteIt=(data)=>{const t=data?new DataTransfer():store;for(const[k,v]of Object.entries(data||{}))t.setData(k,v);(document.activeElement||document.body).dispatchEvent(new ClipboardEvent('paste',{clipboardData:t,bubbles:true,cancelable:true}))}`);
  await p.open(DECK);
  // Lists by typing
  await p.click(await p.on(300, 70)); await p.type('Title'); await p.key('Enter', CTRL);
  check('Ctrl and Enter goes to the next box', await p.get(`d.writer?.id===s.objects[1].id`));
  await p.type('- one\n'); await p.key('Tab'); await p.type('two'); await p.key('Enter'); await p.type('three'); await p.key('Tab', SHIFT);
  check('Tab makes levels', same((await body()).map((l) => l[2]), [0, 1, 0]), await body());
  await p.key('&', CTRL | SHIFT, 'Digit7'); check('a numbered list', (await body())[2][1] === 'number', await body());
  await p.key('Escape'); await p.key('Escape');
  // A box as a whole
  await p.click(p.button('Slides') || '.sl-area').catch(() => {}); await p.click(await p.on(300, 70)); await p.key('Escape'); await p.key('b', CTRL);
  check('Ctrl+B for the whole box', await p.get(`s.objects[0].text[0].runs[0].a.bold`) === 1 || await p.get(`s.objects[0].text[0].runs[0].a.bold`) === 0, await p.get('s.objects[0].text'));
  await btn('size'); await p.shot('text-sizes'); await p.c('Input.insertText', { text: '50' }); await p.key('Enter'); check('a size that is typed', await p.get(`s.objects[0].text[0].runs[0].a.pt`) === 50, await p.get('s.objects[0].text[0].runs'));
  await btn('ink'); await p.shot('text-colours'); await p.click(`(document.querySelectorAll('.sl-colours .grid button')[4])`); check('a colour of the theme', await p.get(`s.objects[0].text[0].runs[0].a.ink`) === 'a1', await p.get('s.objects[0].text[0].runs'));
  await btn('face'); await item('Serif'); check('a typeface', await p.get(`s.objects[0].text[0].runs[0].a.face`) === 'serif', await p.get('s.objects[0].text[0].runs'));
  await btn('left'); await item('CentreCtrl+Shift+E'); check('in the middle', await p.get(`s.objects[0].text[0].a.align`) === 'center', await p.get('s.objects[0].text[0].a'));
  for (let i = 0; i < 5; i++) await p.key('z', CTRL);
  check('all of it taken back', same(await p.get(`[s.objects[0].text[0].a,s.objects[0].text[0].runs[0].a]`), [{}, {}]), await p.get('s.objects[0].text'));
  // A shape
  await go('two'); await p.click(await p.on(220, 160), { times: 2 });
  check('a double click writes in a shape', await p.get(`d.writer?.id==='box'`));
  await p.key('End'); await p.type(' it'); await p.key('a', CTRL); await p.js(`getSelection().selectAllChildren(document.querySelector('.sl-writes'))`).catch(() => {}); check('words in a shape', await words('box') === 'Inside it', await words('box'));
  await p.key('k', CTRL); await sleep(120); await p.type('example.org'); await p.shot('text-link'); await p.key('Enter'); await sleep(60);
  check('a link', await p.get(`o('box').text[0].runs[0].a.link`) === 'https://example.org' || await p.get(`o('box').text[0].runs[0].a.link`) === 'https://example.org/', await p.get(`o('box').text`));
  await p.key('Escape'); await p.key('Escape');
  await p.click(await p.on(220, 160)); await p.key('k', CTRL); await sleep(100); await p.click(`(document.querySelector('.sl-pop .inner button'))`); check('a shape that leads to a slide', await p.get(`o('box').a.link`) === '#one', await p.get(`o('box').a`));
  await p.key('Escape');
  // Tables
  await p.click(await p.on(140, 316), { times: 2 }); check('a click in a cell writes', await p.get(`!!d.writer?.table`));
  await p.type('A'); await p.key('Tab'); await p.type('B'); await p.key('Tab'); await p.type('C'); await p.key('Tab'); await p.type('1'); await p.key('ArrowDown'); await p.type('x');
  check('Tab and arrows go from cell to cell', same(await p.get(`o('t').table.rows.map(r=>r.cells.map(c=>F.plain?.(c)))`), [['A', 'B', 'C'], ['1', '', ''], ['x', '', '']]), await p.get(`o('t').table.rows.map(r=>r.cells.map(c=>F.plain(c)))`));
  await btn('fill'); await p.click(`(document.querySelectorAll('.sl-colours .grid button')[14])`); check('a cell with a colour', await p.get(`Object.values(o('t').table.rows[2].looks)[0]?.paint`) === 'a1~30', await p.get(`o('t').table.rows[2]`));
  await btn('cells'); await p.shot('text-cells'); await item('Column after'); await btn('cells'); await item('Row below'); check('rows and columns', await p.get(`[o('t').table.rows.length,o('t').table.cols.length].join()`) === '4,4', await p.get(`o('t').table`));
  const cell = async (r, c) => p.pos(`(document.querySelector('.sl-area .sl-table').rows[${r}].cells[${c}])`);
  await p.drag(await cell(0, 1), await cell(1, 2)); await btn('cells'); await item('Join cells'); check('cells are joined', await p.get(`o('t').table.rows.flatMap(r=>Object.values(r.looks||{})).filter(l=>l.of).length`) === 3, await p.get(`o('t').table.rows.map(r=>r.looks)`));
  await p.shot('text-table'); await btn('cells'); await item('Split cell'); check('and split', await p.get(`o('t').table.rows.flatMap(r=>Object.values(r.looks||{})).filter(l=>l.of).length`) === 0);
  const wide = await p.get(`o('t').table.cols.map(c=>c.w)`), edge = await p.js(`(()=>{const r=document.querySelector('.sl-area .sl-table').rows[0].cells[0].getBoundingClientRect();return [r.right,r.top+8]})()`);
  await p.drag(edge, [edge[0] + 40, edge[1]]); check('the line between columns can be dragged', (await p.get(`o('t').table.cols.map(c=>c.w)`))[0] > wide[0], [wide, await p.get(`o('t').table.cols.map(c=>c.w)`)]);
  await p.key('Escape'); await p.key('Escape');
  // Copying
  await p.click(await p.on(220, 160)); const types = await p.js(`copyIt('copy')`); check('copying gives text, a page and its own kind', types.length === 3, types);
  await go('one'); await p.js('Slides.now().stage.focus()'); await p.js('pasteIt()'); check('pasted on another slide', await p.get(`s.objects.length===3&&s.objects[2].a.form==='roundRect'&&s.objects[2].box[0]`) === 100, await p.get('s.objects.map(o=>o.a)'));
  await p.js('pasteIt()'); check('and again beside it', await p.get(`s.objects.length`) === 4 && await p.get(`s.objects[3].box[0]`) !== 100, await p.get('s.objects.map(o=>o.box)'));
  await p.js(`copyIt('cut')`); check('cut takes it away', await p.get(`s.objects.length`) === 3);
  await p.js(`pasteIt({'text/plain':'Line one\\nLine two'})`); check('text becomes a box', await p.get(`F.wordsOf(d.objects[0])`) === 'Line one\nLine two', await p.get('d.objects'));
  await p.js(`pasteIt({'text/html':'<p>Some <b>bold</b> <a href="javascript:alert(1)">bad</a> <a href="https://example.org">good</a><img src=x onerror=alert(1)><script>alert(1)</scr'+'ipt></p><ul><li>a<ul><li>b</li></ul></li></ul>','text/plain':'x'})`);
  const pasted = await p.get('d.objects[0].text'); check('a page keeps its bold words and lists, and no script', pasted[0].runs.some((r) => r.a.bold && r.t === 'bold') && !JSON.stringify(pasted).includes('javascript') && pasted.some((q) => q.a.level === 1), pasted);
  await p.js(`pasteIt({'text/html':'<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>','text/plain':'x'})`); check('a table of another program', await p.get(`d.objects[0].table?.rows.length===2&&F.wordsOf(d.objects[0])`) === 'a\tb\nc\td', await p.get('d.objects[0]'));
  await p.js(`pasteIt({'text/plain':''})`);
  // A picture
  await p.js(`(async()=>{const c=document.createElement('canvas');c.width=400;c.height=200;const g=c.getContext('2d');g.fillStyle='#a34';g.fillRect(0,0,400,200);g.fillStyle='#fff';g.beginPath();g.arc(100,100,60,0,7);g.fill();const b=await new Promise(r=>c.toBlob(r,'image/png'));const t=new DataTransfer();t.items.add(new File([b],'a.png',{type:'image/png'}));(document.activeElement||document.body).dispatchEvent(new ClipboardEvent('paste',{clipboardData:t,bubbles:true,cancelable:true}))})()`);
  await until('a picture is pasted', () => p.get(`d.objects[0]?.kind==='pic'&&d.objects[0].box[2]===2*d.objects[0].box[3]`));
  await btn('crop'); await sleep(150); await p.shot('text-crop'); const [x, y, cw, ch] = await p.get('d.objects[0].box'); await p.drag(await p.on(x + cw, y + ch / 2), await p.on(x + cw / 2, y + ch / 2)); await p.key('Enter');
  const c = await p.get('[d.objects[0].a.crop,d.objects[0].box]'); check('it can be cropped', Math.abs((c[0]?.[1] || 0) - 0.5) < 0.03 && Math.abs(c[1][2] - cw / 2) < 6, c);
  await p.key('z', CTRL); check('and that be taken back', !await p.get('d.objects[0].a.crop'));
  const wrong = await p.js(`(async()=>{const t=new DataTransfer();t.items.add(new File([new Uint8Array(900)],'a.png',{type:'image/png'}));(document.activeElement||document.body).dispatchEvent(new ClipboardEvent('paste',{clipboardData:t,bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,300));return document.querySelector('.sl-says,.sl-say,[role=status]')?.textContent||''})()`); check('a picture that is none is said', wrong.length > 5, wrong);
  await until('it is saved', () => p.js('!Slides.now().dirty&&!Slides.now().saving')); check('and can be read', await p.js(`Slides.format.read(Slides.format.write(Slides.now().deck)).slides.length`) === 2);
});
