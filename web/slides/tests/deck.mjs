// The list of slides, layouts, themes, the panels at the side, finding, and what an import left out.
import { live, CTRL, SHIFT, sleep } from './live.mjs';
const DECK = `(()=>{const F=Slides.format,X=Slides.edit;let d=F.make({});for(let i=0;i<6;i++){const s=X.newSlide(d,i?'content':'title');s.id='s'+i;s.objects[0]={...s.objects[0],text:F.text('Slide '+i)};if(i)s.objects[1]={...s.objects[1],text:F.text('Point one of '+i,'Point two')};d=X.insert(d,i,s)}return d})()`;
live('deck', 7703, async (w) => {
  const p = await w.window(), { check, until } = w, order = () => p.get(`d.deck.slides.map(s=>s.id.replace('s','')).join('')`), picked = () => p.get(`d.picked.map(s=>s.replace('s','')).join('')`), item = (i) => p.pos(`(document.querySelector('.sl-list .leaf[data-id=s${i}] .mini'))`);
  const btn = async (name) => { await sleep(60); await p.click(`[data-do=${name}]`); await sleep(180); }, line = async (t, box = '.sl-pop') => { await p.click(p.button(t, box)); await sleep(120); }, choose = (label, i) => p.js(`(()=>{const s=document.querySelector('.sl-side select[aria-label="${label}"]');s.selectedIndex=${i};s.dispatchEvent(new Event('change'))})()`).then(() => sleep(80));
  await p.open(DECK); await sleep(200); await p.shot('deck-1');
  await p.click(await item(2)); check('a click shows a slide', await p.get('d.now') === 's2');
  await p.click(await item(4), { modifiers: SHIFT }); check('Shift takes several', await picked() === '234', await picked());
  await p.click(await item(3), { modifiers: CTRL }); check('Ctrl takes one out', await picked() === '24', await picked());
  const to = await p.js(`(()=>{const r=document.querySelector('.sl-list .leaf[data-id=s0]').getBoundingClientRect();return [r.left+60,r.top+4]})()`); await p.drag(await item(2), to, 12); await sleep(260);
  check('dragging moves both', await order() === '240135', await order());
  await p.key('z', CTRL); check('undo', await order() === '012345', await order());
  await p.click(await item(1)); await p.key('ArrowDown', CTRL); check('Ctrl and an arrow moves it', await order() === '021345', await order());
  await p.key('ArrowUp', CTRL); await p.key('ArrowDown'); check('an arrow goes on', await p.get('d.now') === 's2' && await order() === '012345', await p.get('d.now'));
  await p.key('h'); check('H skips it', await p.get('s.a.skip') === 1); await p.shot('deck-skip'); await p.key('h');
  await p.key('d', CTRL); check('Ctrl+D makes a copy', (await order()).length > 6 && await p.get('d.deck.slides.length') === 7 && await p.get('d.index') === 3);
  await p.key('Delete'); check('Delete takes it away', await p.get('d.deck.slides.length') === 6);
  await p.key('a', CTRL); await p.key('Delete'); check('one slide always stays', await p.get('d.deck.slides.length') === 1); await p.key('z', CTRL);
  const was = await p.js(`document.querySelector('.sl-list').scrollTop`), deck = await p.js('Slides.format.write(Slides.now().deck).length'); await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 400 }); await p.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 100, y: 300, deltaX: 0, deltaY: 100, modifiers: CTRL }); await sleep(100);
  check('the wheel changes nothing', await p.js('Slides.format.write(Slides.now().deck).length') === deck && await p.js('Slides.now().stage.zoom') === 0, was);
  // Layouts
  await p.click(await item(1)); await btn('layout'); await p.shot('deck-layouts'); await line('Two columns'); check('another layout keeps the words', await p.get(`s.layout==='two'&&F.wordsOf(s.objects[1])`) === 'Point one of 1\nPoint two', await p.get('s'));
  await btn('kinds'); await line('Section'); check('a new slide with a layout', await p.get(`s.layout`) === 'section'); await p.key('z', CTRL);
  // Themes
  await btn('theme'); await sleep(200); await p.shot('deck-theme'); const cards = await p.js(`document.querySelectorAll('.sl-side .motif').length`); check('six themes', cards === 6, cards);
  await p.click(`(document.querySelectorAll('.sl-side .motif')[3])`); await sleep(250); check('another theme changes the deck', await p.get('d.deck.theme.name') === 'night'); await p.shot('deck-night');
  await p.click(`(document.querySelectorAll('.sl-side .palette')[1])`); check('and other colours', !!await p.get('d.deck.theme.colours'), await p.get('d.deck.theme')); await choose('Typeface of titles', 2); check('and typefaces', await p.get('d.deck.theme.head') === 'serif', await p.get('d.deck.theme'));
  await p.click('.sl-side header button'); check('the panel closes', !await p.js(`!!document.querySelector('.sl-side')`));
  // Background
  await p.key('Escape'); await btn('ground'); await line('Two colours'); await p.shot('deck-ground'); check('a background of two colours', Array.isArray(await p.get('s.a.fill')), await p.get('s.a')); await p.key('Escape'); await p.key('z', CTRL); await p.key('z', CTRL);
  // Motion
  await p.click(await item(3)); await btn('motion'); await line('Glide', '.sl-side'); check('how a slide comes in', await p.get('s.a.trans') === 'move');
  await p.click(await p.on(300, 70)); await p.key('Escape'); await sleep(60); await line('Add the selected', '.sl-side'); check('a step', await p.get('s.steps[0]?.a.how') === 'fade', await p.get('s.steps')); await choose('How', 2); await choose('From', 0); check('that moves from the left', await p.get(`s.steps[0].a.how+s.steps[0].a.from`) === 'moveleft', await p.get('s.steps')); await p.shot('deck-motion');
  await btn('motion');
  // Arrange
  await p.click(await p.on(300, 70)); await p.key('Escape'); await btn('arrange'); await sleep(150); await p.click('.sl-side .field input'); await p.key('a', CTRL); await p.c('Input.insertText', { text: '100' }); await p.key('Enter'); await sleep(60); await p.shot('deck-arrange'); check('a place as a number', await p.get('s.objects[0].box?.[0]') === 100, await p.get('s.objects[0].box'));
  await btn('arrange'); await p.key('Escape');
  // Find and replace
  await p.key('h', CTRL); await p.c('Input.insertText', { text: 'point' }); await sleep(80); check('finding counts', /of 10/.test(await p.js(`document.querySelector('.sl-find').textContent`)), await p.js(`document.querySelector('.sl-find').textContent`)); await p.shot('deck-find');
  await p.click(`(document.querySelector('.sl-find input[aria-label="Replace with"]'))`); await p.c('Input.insertText', { text: 'Reason' }); await p.click(p.button('All')); check('all are replaced', !/point/i.test(await p.js('Slides.text(Slides.format.write(Slides.now().deck))')) && /Reason two/.test(await p.js('Slides.text(Slides.format.write(Slides.now().deck))'))); await p.key('Escape');
  // Numbers, size
  await btn('more'); await p.shot('deck-more'); await line('Slide numbers and footer'); await p.click('dialog.box input[type=checkbox]'); await p.click('dialog.box input[type=text]'); await p.c('Input.insertText', { text: 'Foot' }); await p.shot('deck-footer'); await line('Done', 'dialog'); check('numbers and a footer', await p.get('d.deck.numbers+d.deck.footer') === '1Foot');
  await btn('more'); await line('Slide size'); await p.shot('deck-size'); await line('4 to 3', 'dialog'); check('another size', await p.get('d.deck.size.join()') === '720,540' && await p.get('s.objects.every(o=>!o.box||o.box[0]+o.box[2]<=721)'), await p.get('s.objects.map(o=>o.box)')); await p.key('z', CTRL);
  // What was left out
  // A typeface that this computer doesn't have, in a PowerPoint file
  const strange = await p.js(`(async()=>{const F=Slides.format,X=Slides.edit;let d=F.make();const s=X.newSlide(d,'content');s.objects[0]={...s.objects[0],text:[F.para('t',F.shape({}),[F.run('Our brand',F.look({face:'No Such Sans Bold'})),F.run(' and',F.look({face:'Arial'}))])]};s.objects[1]={...s.objects[1],text:[F.para('u',F.shape({}),[F.run('More of it',F.look({face:'No Such Sans'}))])]};d=X.insert(d,0,s);const b=new Uint8Array(await (await Slides.exports.pptx(F.write(d),'x')).arrayBuffer()),left=[];const out=F.read(await Slides.imports.pptx(b,'x',{left}));return [left,out.missed||null]})()`);
  check('a typeface that isn’t here is named, once, with what stands in', strange[0].length === 1 && /^the typeface No Such Sans( Bold)?, shown as Inter$/.test(strange[0][0]) && strange[1] === null, strange);
  await p.open(`({...Slides.format.read(Slides.blank()),missed:['Charts (2)','Comments']})`); await sleep(80); check('what an import left out is said', await p.js(`!!document.querySelector('.sl-strip')`)); await line('Show them', '.sl-strip'); await p.shot('deck-missed'); await line('OK', 'dialog'); await line('Hide', '.sl-strip'); check('until it is hidden', await p.js(`!document.querySelector('.sl-strip')&&!Slides.now().deck.missed`));
  await p.open(`(()=>{const F=Slides.format,X=Slides.edit;let d=F.make({});for(let i=0;i<400;i++)d.slides.push({...X.newSlide(d,'content'),id:'s'+i,objects:X.newSlide(d,'content').objects.map(o=>o.text?{...o,text:F.text('Slide '+i)}:o)});return d})()`); const t = await p.js(`(()=>{const d=Slides.now(),X=Slides.edit,t=performance.now();for(let i=0;i<20;i++)d.apply(X.moveBy(d.deck,'s0',[d.slide.objects[0].id],1,0));return (performance.now()-t)/20})()`); w.say(`an edit in a deck of 400 slides takes ${t.toFixed(1)} ms`); check('a deck of 400 slides is quick', t < 30, t);
});
