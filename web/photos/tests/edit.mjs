// Editing, turning, going back, and copies without details. node web/photos/tests/edit.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { live, photos, sleep } from './live.mjs';
live('edit', 8063, async (w) => {
  const p = await w.window(), t = photos(p); await p.js('page.shown'); await t.settle();
  const id = await t.app('a.items.find((x)=>x.lat!==undefined&&x.lat!==null&&x.fact.w>x.fact.h).id'), J = JSON.stringify(id);
  const file = () => p.js(`(async()=>{const b=await page.now.drive.get(${J}),r=await Photos.reader.read(b),m=await createImageBitmap(b);return {w:m.width,h:m.height,turn:r.turn,date:r.date?.t,camera:r.camera,place:!!r.place,size:b.size,n:page.now.drive.files.get(${J}).v.length}})()`), was = await file();
  await t.app(`a.open(${J})`); await sleep(700); await p.key('e'); await sleep(900); await p.shot('edit-crop');
  // Cutting by dragging a corner.
  const r = await p.js('(()=>{const r=document.querySelector(".alp-frame").getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()'); await p.drag([r[0], r[1]], [r[0] + r[2] / 3, r[1] + r[3] / 4], { mid: () => p.shot('edit-cutting') }); await sleep(200);
  await p.shot('edit-cut'); await t.button('Light'); await sleep(200); await p.js('(()=>{const i=[...document.querySelectorAll(".alp-slide input")][0];i.value=40;i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new Event("change",{bubbles:true}))})()'); await sleep(300); await p.shot('edit-light');
  // The wheel over a slider changes nothing.
  const v = () => p.js('document.querySelector(".alp-slide input").value'), v0 = await v(); await p.js('document.querySelector(".alp-slide input").focus()'); const at = await p.pos('.alp-slide input'); await t.wheel(at, 200); await sleep(150); w.same('the wheel moves no slider', await v(), v0);
  // Not saved yet, so it can't be closed.
  w.check('closing is refused', /still editing/.test(await p.js('page.now.program.close().then(()=>"closed",(e)=>e.message)')));
  // Holding shows the original.
  const cmp = await p.pos('.alp-compare'); await p.mouse('mouseMoved', ...cmp, { button: 'none' }); await p.mouse('mousePressed', ...cmp); await sleep(300); await p.shot('edit-original'); await p.mouse('mouseReleased', ...cmp); await sleep(200);
  await p.key('z', 2); await p.key('z', 2); await sleep(200); w.same('undone step by step', await t.app('a.viewer.editor.dirty'), false); await p.key('y', 2); await p.key('y', 2); await sleep(200); w.same('and again', await t.app('a.viewer.editor.dirty'), true);
  await t.button('Save'); await w.until('saved', () => t.app('!a.viewer.editor'), 9000); await sleep(400); const now = await file();
  w.check('smaller', now.w < was.w * 0.72 && now.h < was.h * 0.8, [was, now]); w.same('date, camera and place are still in it', [now.date, now.camera, now.place], [was.date, was.camera, true]); w.same('a new version of the same file', now.n, was.n + 1); await p.shot('edit-saved');
  // One click back.
  if (!(await p.js('!!document.querySelector(".alp-known")'))) await p.key('i'); await sleep(300); await p.shot('edit-known'); await p.click(`([...document.querySelectorAll('.alp-known button')].find((b)=>/original/i.test(b.textContent)))`); await sleep(600); const back = await file(); w.same('the original again', [back.w, back.h, back.size], [was.w, was.h, was.size]); w.same('and nothing says edited', await t.app(`!!a.book.pic(${J}).was`), false);
  await t.app('a.undo()'); await sleep(500); w.same('that can be undone too', (await file()).w, now.w); await t.app('a.redo()'); await sleep(500);
  // Turning.
  await p.key('r'); await sleep(700); const turned = await file(); w.same('turned by its note, so it stays as good as it was', [turned.w, turned.h, turned.turn, Math.abs(turned.size - was.size) < 200], [was.h, was.w, 6, true]); await p.key('z', 2); await sleep(500); w.same('and back', [(await file()).w, (await file()).size], [was.w, was.size]);
  // Without the place.
  await p.key('e'); await sleep(900); await t.button('Filters'); await sleep(300); await p.click(`([...document.querySelectorAll('.alp-looks button')].find((b)=>/Warm/.test(b.textContent)))`); await sleep(200); await p.shot('edit-looks'); await p.click('.alp-lower .alp-tickbox input'); await t.button('Save'); await w.until('saved', () => t.app('!a.viewer.editor'), 9000); await sleep(300); const bare = await file(); w.same('the place is gone, the rest is there', [bare.place, bare.camera, bare.date, bare.w], [false, was.camera, was.date, was.w]);
  await t.app(`a.original(${J})`); await sleep(500);
  // As a copy.
  await p.key('e'); await sleep(800); await t.button('Rotate right'); await sleep(200); await t.button('More ways'); await sleep(200); await t.menu('Save as'); await w.until('saved as a copy', () => t.app('!a.viewer.editor'), 9000); await sleep(400); w.same('the picture itself is as it was', (await file()).w, was.w); w.same('and there is one more', await t.app('a.lib.items.size'), 91);
  while (await t.app('!!a.viewer')) { await p.key('Escape'); await sleep(400); }
  // A copy for somebody else.
  await p.js(`page.app.bareCopy([${J}]);0`); await sleep(300); await p.shot('edit-bare'); await t.button('Save copy'); await w.until('downloaded', () => readdirSync(w.dir).some((f) => f.endsWith('.jpg')), 6000); await sleep(300);
  const f = readdirSync(w.dir).find((x) => x.endsWith('.jpg')), b = readFileSync(`${w.dir}/${f}`); w.check('nothing is in it but the picture', !b.includes('Exif') && !b.includes('NIKON') && !b.includes('Pixel') && !b.includes('iPhone') && b.length > 5000, b.length);
  // A damaged picture and one of another kind.
  await p.js(`(async()=>{const d=page.now.drive,x=d.adder();await x.add(['Photos'],'broken.jpg',new Blob([new Uint8Array(900).fill(7)])).done;await x.add(['Photos'],'phone.heic',new Blob([Uint8Array.from([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0,109,105,102,49,104,101,105,99])])).done;x.done()})()`); await t.settle(); await t.app('a.fresh(true)'); await sleep(300);
  await t.app(`a.open(a.items.find((x)=>x.name==='phone.heic').id)`); await sleep(900); await p.shot('edit-heic'); w.check('HEIC says so', /HEIC/.test(await t.text('.alp-trouble')), await t.text('.alp-trouble')); await t.app('a.viewer.close(true)'); await t.app(`a.open(a.items.find((x)=>x.name==='broken.jpg').id)`); await sleep(900); await p.shot('edit-broken'); w.check('a damaged one too', /./.test(await t.text('.alp-trouble')), await t.text('.alp-trouble')); await t.app('a.viewer.close(true)');
  await p.js('page.now.program.close()');
});
