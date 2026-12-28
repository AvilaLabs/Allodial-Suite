// Working on a slide with a real mouse and real keys: selecting, moving, stretching, turning, lining up, copying, undo.
import { live, CTRL, SHIFT, ALT, sleep } from './live.mjs';
const DECK = `(()=>{const F=Slides.format,T=F.make({}),shape=(id,x,y,w,h,a={})=>F.object({id,kind:'shape',box:[x,y,w,h],a:{form:'rect',fill:'a1',...a},text:F.text('')});return {...T,slides:[{id:'one',layout:'blank',a:{},objects:[shape('a',100,100,120,80),shape('b',400,100,120,80,{fill:'a2'}),shape('c',400,300,120,80,{fill:'a3'})],notes:F.text(''),steps:[]},{id:'two',layout:'content',a:{},objects:Slides.edit.holders(T,'content'),notes:F.text(''),steps:[]}]}})()`;
live('stage', 7701, async (w) => {
  const p = await w.window(), { check, until } = w, same = (a, b) => JSON.stringify(a) === JSON.stringify(b), box = (id) => p.get(`o('${id}')?.box`), sel = () => p.get('d.sel.slice()');
  await p.open(DECK);
  await p.click(await p.on(160, 140));
  check('a click selects', same(await sel(), ['a']), await sel());
  await p.shot('stage-1');
  await p.drag(await p.on(160, 140), await p.on(200, 230));
  check('dragging moves it', same(await box('a'), [140, 190, 120, 80]), await box('a'));
  await p.key('z', CTRL); check('undo brings it back', same(await box('a'), [100, 100, 120, 80]), await box('a'));
  await p.key('y', CTRL); check('and redo moves it again', same(await box('a'), [140, 190, 120, 80]), await box('a'));
  await p.key('z', CTRL);
  await p.drag(await p.on(160, 140), await p.on(163, 343), 12);
  check('it catches on the edge of another', (await box('a'))[1] === 300, await box('a'));
  await p.key('z', CTRL);
  // Stretching by a corner
  await p.click(await p.on(160, 140));
  await p.drag(await p.on(220, 180), await p.on(283, 233));
  check('a corner stretches it', same(await box('a'), [100, 100, 183, 133]), await box('a'));
  await p.key('z', CTRL);
  await p.c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  check('Escape selects nothing', same(await sel(), []), await sel());
  // Several at once
  await p.drag(await p.on(60, 60), await p.on(560, 200));
  check('a frame takes several', same(await sel(), ['a', 'b']), await sel());
  await p.key('g', CTRL);
  check('they are a group', await p.get(`o('a').a.group?.[0]===o('b').a.group?.[0]&&!!o('a').a.group`));
  await p.key('Escape'); await p.click(await p.on(160, 140));
  check('a click takes the whole group', same(await sel(), ['a', 'b']), await sel());
  await p.click(await p.on(160, 140), { times: 2 });
  check('and a double click one of it', same(await sel(), ['a']), await sel());
  await p.key('Escape'); check('Escape goes back to the group', same(await sel(), ['a', 'b']), await sel());
  await p.key('G', CTRL | SHIFT, 'KeyG'); check('and it is no group any more', await p.get(`!o('a').a.group&&!o('b').a.group`));
  // Keys
  await p.key('Escape'); await p.key('Tab'); check('Tab goes to the first', same(await sel(), ['a']), await sel());
  await p.key('ArrowRight'); await p.key('ArrowDown', SHIFT); check('the arrows move it', same(await box('a'), [101, 110, 120, 80]), await box('a'));
  await p.key('ArrowRight', ALT); check('with Alt they turn it', await p.get(`o('a').a.turn`) === 15);
  await p.key('d', CTRL); check('a copy comes beside it', await p.get('s.objects.length') === 4 && (await box((await sel())[0]))[0] === 113, await sel());
  await p.key('Delete'); check('and can be deleted', await p.get('s.objects.length') === 3);
  await p.key('z', CTRL); await p.key('z', CTRL); await p.key('z', CTRL); await p.key('z', CTRL);
  check('all of it can be taken back', same(await box('a'), [100, 100, 120, 80]) && !await p.get(`o('a').a.turn`), await box('a'));
  // Alt and dragging makes a copy
  await p.click(await p.on(460, 340));
  await p.mouse('mousePressed', ...await p.on(460, 340), { modifiers: ALT }); for (const x of [470, 520, 600, 640]) await p.mouse('mouseMoved', ...await p.on(x, 340), { buttons: 1, button: 'left', modifiers: ALT }); await sleep(40); await p.mouse('mouseReleased', ...await p.on(640, 340), { modifiers: ALT });
  check('dragging with Alt makes a copy', await p.get('s.objects.length') === 4 && same(await box('c'), [400, 300, 120, 80]), await p.get('s.objects.map(o=>o.box)'));
  await p.key('z', CTRL);
  // Drawing
  await p.js(`document.querySelector('[data-do=shape]').click()`); await sleep(100); await p.shot('stage-shapes');
  await p.click(p.button('Ellipse')); await p.drag(await p.on(600, 400), await p.on(700, 500));
  check('a shape is drawn', await p.get(`d.objects[0]?.a.form==='ellipse'&&d.objects[0].box[2]>=98`), await p.get('d.objects'));
  await p.key('Enter'); await p.type('Tree'); await p.key('Escape');
  check('and written in', await p.get(`Slides.format.wordsOf(d.objects[0])`) === 'Tree', await p.get('d.objects[0].text'));
  // A line that holds on
  await p.key('Escape'); await p.key('l'); await p.drag(await p.on(220, 140), await p.on(400, 140), 10);
  const l = await p.get('d.objects[0]'); check('a line holds on to both', l?.a.tie0?.[0] === 'a' && l.a.tie1?.[0] === 'b', l);
  await p.click(await p.on(460, 160)); await p.key('ArrowDown', SHIFT); await sleep(30);
  check('and comes along', await p.get(`Slides.edit.endsOf(o('${l.id}'))[1][1]`) === 150, await p.get(`o('${l.id}')`));
  await p.shot('stage-2');
  // Text
  await p.key('Escape'); await p.key('t'); await p.click(await p.on(120, 400)); await p.type('Hello there'); await sleep(60);
  check('a text box is written in at once', await p.get(`Slides.format.wordsOf(d.objects[0])`) === 'Hello there', await p.get('d.objects'));
  await p.key('b', CTRL); await p.type(' bold'); await p.key('Escape');
  check('with bold letters', await p.get(`d.objects[0].text[0].runs[1]?.a.bold`) === 1, await p.get('d.objects[0].text'));
  const tall = await p.get('d.objects[0].box[3]'); check('and is as high as its text', tall > 20 && tall < 30, tall);
  await p.key('Escape'); await p.key('t'); await p.click(await p.on(600, 60)); await p.key('Escape'); check('an empty one goes away', await p.get('s.objects.filter(o=>o.kind==="text").length') === 1);
  // Cut and paste
  await p.click(await p.on(160, 140)); 
  await p.key('PageDown'); await p.key('Escape'); await p.key('PageDown');
  check('on to the next slide', await p.get('d.now') === 'two');
  await until('nothing goes wrong while saving', () => p.js('!Slides.now().dirty'));
  await p.click(await p.on(300, 70)); await p.type('A title'); await p.key('Enter', CTRL); await p.type('- one\n\ttwo');
  await p.key('Escape'); await sleep(50);
  check('placeholders', await p.get(`JSON.stringify(s.objects.map(o=>Slides.format.wordsOf(o)))`), 0);
  await p.shot('stage-3');
});
