// Albums, choosing, dragging, undoing, and what another computer did meanwhile. node web/photos/tests/albums.mjs
import { live, photos, sleep } from './live.mjs';
live('albums', 8062, async (w) => {
  const p = await w.window(), t = photos(p); await p.js('page.shown'); await t.settle();
  const inside = (n) => t.app(`(()=>{const x=[...a.book.doc.albums.values()].find((x)=>x.name===${JSON.stringify(n)});return x&&F.inOrder?F.inOrder(x).length:x?x.pics.size:null})()`), ids = () => t.app('a.items.map((x)=>x.id)');
  // A new one out of two chosen pictures.
  await p.key('Home'); await p.key(' '); await p.key('ArrowRight'); await p.key(' '); w.same('chosen with the space bar', await t.app('a.picked.size'), 2);
  await p.key('l'); await sleep(250); await p.shot('albums-menu'); await t.menu('New album'); await sleep(250); await p.type('Boats'); await p.key('Enter'); await sleep(400); w.same('a new album with both', await inside('Boats'), 2);
  await p.key('z', 2); await sleep(200); w.same('undone', await inside('Boats'), null); await p.key('y', 2); await sleep(200); w.same('and there again', await inside('Boats'), 2);
  // Dragging into an album at the side.
  await p.js('page.app.go("photos")'); await sleep(400); await p.key('Escape'); const to = await p.pos(`([...document.querySelectorAll('.alp-nav [data-album]')].find((b)=>/Boats/.test(b.textContent)))`), from = await p.pos(t.tile(2));
  await p.drag(from, to, { mid: async () => { await p.shot('albums-drag'); w.check('it shows where it goes', await p.js('!!document.querySelector(".alp-nav .over")')); } }); await sleep(300); w.same('dragged in', await inside('Boats'), 3); w.check('a drag doesn’t open it', !(await t.app('!!a.viewer')));
  // The own order in an album.
  await p.click('.alp-nav [data-album]:not([data-album=new])'); await sleep(500); const name = await t.text('.alp-top strong'), old = await ids(); w.check('an album', old.length > 2, [name, old.length]);
  const a = await p.pos(t.tile(0)), b = await p.js(`(()=>{const r=${t.tile(2)}.getBoundingClientRect();return [r.right-8,r.top+r.height/2]})()`); await p.drag(a, b, { mid: () => p.shot('albums-order') }); await sleep(500);
  w.same('the first went behind the third', await ids(), [old[1], old[2], old[0], ...old.slice(3)]); await p.key('z', 2); await sleep(300); w.same('and back', await ids(), old);
  // Archiving leaves the album alone.
  await p.js('page.app.go("album:coast")'); await sleep(400); const n = await t.app('a.items.length'), id = (await ids())[0]; await t.app(`a.archive([${JSON.stringify(id)}])`); await sleep(200); w.same('archived and still in the album', await t.app('a.items.length'), n); await p.js('page.app.go("photos")'); await sleep(300); w.same('out of the timeline', await t.app(`[a.items.length,a.drive.has(${JSON.stringify(id)})]`), [89, true]); await p.js('page.app.go("hidden")'); await sleep(300); w.same('in the archive', await ids(), [id]); await t.app('a.undo()'); await sleep(200); await p.js('page.app.go("photos")'); await sleep(200);
  // Deleting deletes the file, and it comes back with everything.
  const gone = await t.app('[...a.book.doc.albums.get("coast").pics.keys()][0]'); await t.app(`a.remove([${JSON.stringify(gone)}])`); await sleep(300); w.same('deleted in Drive', await t.app(`page.now.drive.files.get(${JSON.stringify(gone)}).gone`), true); w.check('it says that', /deleted from Drive/.test(await t.toast())); await p.key('z', 2); await sleep(300); w.same('back, and in its album', await t.app(`[page.now.drive.files.get(${JSON.stringify(gone)}).gone,a.lib.items.has(${JSON.stringify(gone)}),a.book.doc.albums.get("coast").pics.has(${JSON.stringify(gone)})]`), [false, true, true]);
  // A date by hand.
  await t.app(`a.pick(null)`); const one = (await ids())[5]; await p.js(`Photos.dateDialog(page.app,[${JSON.stringify(one)}]);0`); await sleep(250); await p.shot('albums-date'); await p.key('Escape'); await p.key('Escape'); await sleep(200);
  await t.app(`a.book.change({pics:[F.pic({...a.book.pic(${JSON.stringify(one)}),when:'1999-07-04'})]},{what:'the date'})`); await sleep(300); w.same('it stands at its new date', (await ids()).at(-1), one); w.check('told apart', await t.app(`a.lib.items.get(${JSON.stringify(one)}).how===5`));
  // Something from another computer, while a caption is being typed.
  await t.app('a.open(a.items[4].id)'); await sleep(600); if (!(await p.js('!!document.querySelector(".alp-note")'))) await p.key('i'); await sleep(200); await p.click('.alp-note'); await p.type('Half a sen');
  await p.js(`(async()=>{const {format:F,merge}=Photos,o=F.read(page.now.file.bytes);o.albums.set('other',F.joined(F.album({id:'other',name:'From elsewhere',made:5}),['m30','m31']));o.seen={...o.seen,elsewhere:1};page.now.program.changed(F.write(o))})()`); await sleep(300); await p.type('tence'); await p.key('Escape'); await sleep(300);
  w.same('what was typed stays', await t.app('a.book.pic(a.items[4].id).note'), 'Half a sentence'); w.same('and the other’s album came', await inside('From elsewhere'), 2); await p.key('Escape'); await sleep(500);
  // Everything is in the file.
  await p.js('page.now.program.save()'); await sleep(200); w.same('saved', await p.js(`(()=>{const d=Photos.format.read(page.now.file.bytes);return [[...d.albums.values()].map((a)=>a.name).sort(),page.now.program.unsaved]})()`), [['Boats', 'From elsewhere', 'The coast', 'Winter walks'], false]);
  await t.button('Albums'); await sleep(600); await p.dark(false); await p.shot('albums-page'); w.same('the page of albums', await p.js('document.querySelectorAll(".alp-card").length'), 5);
  await p.click('.alp-albums .alp-card.new'); await sleep(250); w.check('a new one asks for its name', await p.js('!!document.querySelector("dialog.alp-box[open] input")')); await p.key('Escape'); await sleep(200);
  // Folders that stay out.
  await p.js('page.app.go("photos")'); await sleep(200); await t.button('More'); await sleep(200); await p.shot('albums-more'); await t.menu('Folders'); await sleep(300); await p.shot('albums-folders'); await p.click('.alp-folders input'); await t.button('Use these'); await sleep(400); w.check('a folder less', await t.app('a.items.length<90'), await t.app('a.items.length')); await t.app('a.undo()'); await sleep(200);
  // Closing.
  await p.js('page.now.program.close()'); w.same('closed without a trace', await p.js('document.querySelectorAll(".alp, .alp-popup, dialog.alp-box").length'), 0);
});
