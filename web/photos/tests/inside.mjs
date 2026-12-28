// Photos inside of Drive, with Drive's made-up files, which are there when the page is opened from the disk. node web/photos/tests/inside.mjs
import { live, photos, sleep, WEB } from './live.mjs';
live('inside', 8067, async (w) => {
  const p = await w.window(`file://${WEB}/index.html`); await sleep(1200); if (await p.js(`!!document.querySelector('dialog[open]')`)) { await p.shot('in-start'); }
  await p.js(`globalThis.__p=()=>document.querySelector('dialog.viewer')?.program`); await p.dark(false); await p.shot('in-drive');
  w.same('Photos is among the favorites, with an icon of its own', await p.js(`(()=>{const b=document.querySelector('[data-side=photos]');return [b?.textContent.trim(),!!b?.querySelector('svg'),b?.querySelector('svg').innerHTML!==document.querySelector('[data-side=calendar] svg').innerHTML]})()`), ['Photos', true, true]);
  await p.click('[data-side=photos]'); await w.until('it opens', () => p.js(`document.querySelectorAll('.alp-tile').length>5`)); await sleep(3500); await p.shot('in-photos');
  // The app isn't given out by Drive, so the test looks for it where Photos puts it.
  const list = () => p.js(`document.querySelector('.alp-title small').textContent`), n = +(await list()); w.check('the pictures of Drive are there', n >= 18, n); w.same('and every one that isn’t a made-up film has a picture', await p.js(`[...document.querySelectorAll('.alp-tile')].filter((t)=>!t.classList.contains('there')&&!t.querySelector('.alp-none')).length`), 0);
  w.same('the album', await p.js(`document.querySelector('.alp-list').innerText.replace(/\\s+/g,' ').trim()`), 'By the sea 9');
  const files = (q) => p.js(`[...S.files.values()].filter((f)=>!cur(f).gone&&(${q})).length`); w.same('what was learned is in files of its own', [await files(`cur(f).name==='Pictures.alfacts'`), await files(`cur(f).name.endsWith('.alpreview')`)], [1, 1]);
  // Deleting, and bringing back with Drive's own means.
  const first = await p.js(`[...document.querySelectorAll('.alp-tile')].find((t)=>S.files.get(t.dataset.id).type==='image').dataset.id`); await p.click(`(document.querySelector('.alp-tile[data-id="${first}"]'))`); await sleep(900); await p.shot('in-viewer'); await p.key('Delete'); await sleep(500); w.same('deleted in Drive', await p.js(`cur(S.files.get('${first}')).gone`), true); await p.key('z', 2); await sleep(500); w.same('and back', await p.js(`cur(S.files.get('${first}')).gone`), false); await p.key('Escape'); await sleep(500);
  // Editing makes a version that Drive shows too.
  await p.click(`(document.querySelector('.alp-tile[data-id="${first}"]'))`); await sleep(800); await p.key('r'); await sleep(900); w.same('turning is a version in Drive', await p.js(`S.files.get('${first}').v.at(-1).act`), 'edited'); await p.key('z', 2); await sleep(700); await p.key('Escape'); await sleep(500);
  // Something that changes in Drive meanwhile.
  await p.js(`(()=>{const f=[...S.files.values()].find((f)=>f.type==='image'&&!cur(f).gone);change([[f,{gone:true}]],'deleted');render();document.querySelector('dialog.viewer').fresh()})()`); await sleep(700); w.same('one less', +(await list()), n - 1);
  // Dropping a file: it goes to Photos, and Drive doesn't take it a second time.
  const before = await files(`f.type==='image'`); await p.js(`(async()=>{const c=new OffscreenCanvas(300,200);c.getContext('2d').fillRect(0,0,300,200);const b=await c.convertToBlob({type:'image/jpeg'}),d=new DataTransfer();d.items.add(new File([b],'dropped.jpg',{type:'image/jpeg'}));const e=document.querySelector('.alp-scroll');for(const k of ['dragenter','dragover','drop'])e.dispatchEvent(new DragEvent(k,{dataTransfer:d,bubbles:true,cancelable:true}))})()`); await w.until('the report', () => p.js(`!!document.querySelector('.alp-report')`)); await sleep(300); w.same('once', await files(`f.type==='image'`), before + 1); await p.shot('in-dropped'); await p.key('Enter'); await sleep(300);
  // Closing keeps it.
  await p.key('f'); await sleep(1200); await p.click('.viewbar [aria-label=Close]'); await sleep(700); w.same('closed', await p.js(`!!document.querySelector('dialog.viewer')`), false); await p.shot('in-after');
  w.check('no menu entry without a name', await p.js(`(()=>{document.querySelector('.add').click();const l=[...document.querySelectorAll('.popup button')].map((b)=>b.textContent.trim());return l.length>3&&l.every((x)=>x&&x!=='undefined')})()`)); await p.key('Escape');
  // The second time nothing is learned again.
  await p.click('[data-side=photos]'); const t0 = Date.now(); await w.until('the second time', () => p.js(`document.querySelectorAll('.alp-tile.there').length>5`)); w.say(`${Date.now() - t0} ms`);
  await p.size(390, 780, true); await sleep(700); await p.shot('in-phone'); void photos;
});
