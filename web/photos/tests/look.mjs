// The timeline and the viewer, with keys, mouse and fingers. node web/photos/tests/look.mjs
import { live, photos, sleep } from './live.mjs';
live('look', 8061, async (w) => {
  const p = await w.window(), t = photos(p); await p.js('page.shown'); await t.settle();
  w.same('all are there and all are read', await t.app('[a.items.length,a.lib.facts.facts.size,a.lib.failed.size]'), [90, 90, 0]);
  w.same('newest first', await t.app('a.items.every((x,i,l)=>!i||l[i-1].t>=x.t)'), true);
  // Every row but the last of a day fills the width, and nothing lies over something else.
  w.same('rows fill the width', await t.app(`(()=>{const L=a.grid.layout,w=a.grid.wide(),rows=new Map();a.items.forEach((_,i)=>{const b=L.box(i);const r=rows.get(b.y)||[];r.push(b);rows.set(b.y,r)});let over=0;for(const r of rows.values()){r.sort((x,y)=>x.x-y.x);r.forEach((b,i)=>{if(b.x+b.w>w+1)over++;if(i&&r[i-1].x+r[i-1].w>b.x+0.5)over++})}return over})()`), 0);
  const top = () => t.app('a.grid.scroll.scrollTop'), level = () => t.app('a.level');
  await t.wheel([600, 500], 700); await sleep(300); w.check('the wheel scrolls', await top() > 300, await top()); w.same('and does nothing else', await level(), 3);
  // Zoom keeps the pictures that were there.
  const mid = await t.app('a.grid.first()'); await t.button('Smaller'); await sleep(400); w.same('one step smaller', await level(), 2);
  w.check('about the same place', await t.app(`(()=>{const L=a.grid.layout,i=a.items.findIndex((x)=>x.id===${JSON.stringify(mid)}),y=L.box(i).y-a.grid.scroll.scrollTop;return y>-300&&y<700})()`));
  await t.button('Larger'); await sleep(300);
  // Jumping by the strip.
  await p.js('page.app.zoom(1)'); await sleep(400); const s = await p.js('(()=>{const r=document.querySelector(".alp-strip").getBoundingClientRect();return [r.left+20,r.top,r.bottom]})()');
  await p.mouse('mouseMoved', s[0], s[1] + 100, { button: 'none' }); await sleep(100); w.check('the strip says the date', await p.js('document.querySelector(".alp-bubble.on")?.textContent.length>3'));
  await p.drag([s[0], s[1] + 50], [s[0], s[2] - 5]); await sleep(300); w.check('and jumps there', await t.app('a.grid.scroll.scrollTop>a.grid.scroll.scrollHeight*0.8')); await p.js('page.app.grid.scroll.scrollTop=0'); await t.app('a.zoom(-1)'); await sleep(400);
  // Keys.
  await p.js('page.app.grid.scroll.focus()'); await p.key('Home'); await p.key('ArrowRight'); await p.key('ArrowRight'); w.same('two to the right', await t.app('a.items.findIndex((x)=>x.id===a.grid.cursor)'), 2);
  await p.key('ArrowRight', 8); await p.key('ArrowRight', 8); w.same('several chosen', await t.app('a.picked.size'), 3); await p.shot('look-picked');
  await p.key('Escape'); w.same('none again', await t.app('a.picked.size'), 0);
  // Opening and going on.
  await p.key('Home'); const name = () => t.text('.alp-viewbar .alp-title'); await p.key('Enter'); await sleep(700); w.check('a picture opens', (await name())?.includes(await t.app('a.items[0].name')), await name());
  w.check('it is the real one, not the small one', await p.js('(()=>{const l=[...document.querySelectorAll(".alp-shot img")];return l.some((i)=>i.naturalWidth>=1000)})()'));
  await p.key('ArrowRight'); await sleep(400); w.check('the next one', (await name()).includes('The last evening'), await name());
  for (let i = 0; i < 8; i++) await p.key('ArrowRight'); await sleep(500); w.check('eight more, quickly', (await name()).includes(await t.app('a.items[9].name')), await name());
  // Wheel in the viewer: it doesn't change the picture or its size. With Ctrl, as a pinch on a trackpad, it zooms.
  const wide = () => p.js('(()=>{const i=[...document.querySelectorAll(".alp-shot img")].map((x)=>x.getBoundingClientRect()).filter((r)=>r.left<innerWidth&&r.right>0);return Math.max(...i.map((r)=>Math.round(r.width)))})()');
  const w0 = await wide(), n0 = await name(); await t.wheel([600, 450], 300); await t.wheel([600, 450], 300); await sleep(300); w.same('the wheel changes nothing here', [await wide(), await name()], [w0, n0]);
  await t.wheel([600, 450], -300, { modifiers: 2 }); await sleep(400); const w1 = await wide(); w.check('Ctrl and wheel zoom in', w1 > w0 * 1.3, [w0, w1]);
  await p.drag([600, 450], [500, 420]); w.same('a drag moves it and doesn’t go on', await name(), n0); await p.key('0'); await sleep(300);
  await p.click([600, 450], { times: 2 }); await sleep(400); w.check('a double click zooms', await wide() > w0 * 1.2, [w0, await wide()]); await p.click([600, 450], { times: 2 }); await sleep(400); w.check('and back', Math.abs(await wide() - w0) < 4, [w0, await wide()]);
  // What is known.
  await p.key('i'); await sleep(300); const known = await t.text('.alp-known'); w.check('details', /From the picture/.test(known) && /1[05]\d\d × \d+/.test(known), known); await p.shot('look-known');
  await p.click('.alp-note'); await p.type('A boat far out'); await p.key('Escape'); await sleep(200); w.same('a caption', await t.app('a.book.pic(a.items[9].id).note'), 'A boat far out'); w.check('still in the viewer', await t.app('!!a.viewer'));
  await p.key('f'); w.same('a favourite', await t.app('!!a.book.pic(a.items[9].id).star'), true); await p.key('z', 2); await sleep(150); w.same('and back', await t.app('!!a.book.pic(a.items[9].id).star'), false);
  await p.key('i'); await sleep(200); await p.key('Escape'); await sleep(500); w.same('closed', await t.app('!!a.viewer'), false);
  w.check('the grid shows where that was', await t.app('(()=>{const b=a.grid.boxOf(a.items[9].id);return b&&b.top<innerHeight&&b.bottom>0})()'));
  // Fingers.
  await p.c('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }); await t.app('a.open(a.items[0].id)'); await sleep(600);
  await t.touch('touchStart', [[900, 450]]); for (let x = 880; x >= 400; x -= 60) { await t.touch('touchMove', [[x, 452]]); await sleep(12); } await t.touch('touchEnd', []); await sleep(500); w.same('a swipe goes on', await t.app('a.viewer.at'), 1);
  const w2 = await wide(); await t.touch('touchStart', [[560, 450], [640, 450]]); for (let d = 10; d <= 150; d += 20) { await t.touch('touchMove', [[560 - d, 450], [640 + d, 450]]); await sleep(12); } await t.touch('touchEnd', []); await sleep(400); w.check('two fingers zoom', await wide() > w2 * 1.5, [w2, await wide()]);
  await p.key('Escape'); await sleep(300); if (await t.app('!!a.viewer')) await p.key('Escape'); await sleep(500); await p.c('Emulation.setTouchEmulationEnabled', { enabled: false });
  // A slide show.
  await t.app('a.play()'); await sleep(900); w.check('it plays', await p.js('!!document.querySelector(".alp-view.playing")')); await p.shot('look-play'); const a = await t.app('a.viewer.it.id'); await p.key('ArrowRight'); await sleep(500); w.check('and can go on by hand', await t.app('a.viewer.it.id') !== a); await p.key('Escape'); await sleep(400); w.same('Escape ends the show', await p.js('!!document.querySelector(".alp-view.playing")'), false); while (await t.app('!!a.viewer')) { await p.key('Escape'); await sleep(400); }
  // Finding.
  await p.key('/'); await p.type('october 2026'); await sleep(500); w.check('by month', await t.app('a.items.length>0&&a.items.every((x)=>new Date(x.t*1000).getUTCMonth()===9)'), await t.app('a.items.length')); w.same('it says how it was read', await t.text('.alp-chips'), 'October 2026'); await p.shot('look-find');
  await p.key('a', 2); await p.type('Lisbon'); await sleep(500); const n = await t.app('a.items.length'); await p.key('a', 2); await p.type('the coast'); await sleep(500); w.same('by album', await t.app('a.items.length'), 14); w.say(`near Lisbon: ${n}`);
  await p.key('a', 2); await p.type('boat'); await sleep(500); w.same('by caption', await t.app('a.items.length'), 1); await p.key('a', 2); await p.type('nikon'); await sleep(500); w.check('by camera', await t.app('a.items.length>0&&a.items.every((x)=>/NIKON/.test(x.fact.camera))'));
  await p.key('a', 2); await p.type('not in an album'); await sleep(500); w.same('those in no album', await t.app('a.items.length'), 62); await p.key('a', 2); await p.type('qqqq'); await sleep(500); await p.shot('look-none'); w.check('nothing found says so', /Nothing found/.test(await t.text('.alp-empty')));
  await p.key('Escape'); await sleep(300); w.same('Escape clears it', await t.app('[a.view,a.items.length]'), ['photos', 90]);
  // Everything can be reached by its name.
  w.same('every button has a name', await p.js('[...document.querySelectorAll(".alp button")].filter((b)=>!(b.getAttribute("aria-label")||b.textContent).trim()).length'), 0);
  // Looks.
  await p.dark(false); await sleep(200); await p.shot('look-light'); await p.size(390, 780, true); await sleep(500); await p.shot('look-phone'); await t.app('a.open(a.items[3].id)'); await sleep(700); await t.app('a.viewer.toggleInfo()'); await sleep(400); await p.shot('look-phone-view');
  w.same('no wider than the phone', await p.js('document.scrollingElement.scrollWidth<=390'), true);
});
