// Pictures, drawing, notes from elsewhere and for elsewhere, all with real files.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { live, sleep, CTRL } from './live.mjs';
const need = createRequire(import.meta.url), Zip = need('../../zip.js'), N = need('../convert.js');
await live('media', 7803, async (w) => {
  const t = await w.window({}), same = async (n, f, want, ms = 1500) => { let v; for (let i = 0; i < ms / 30; i++) { v = await f(); if (JSON.stringify(v) === JSON.stringify(want)) break; await sleep(30); } w.check(n, JSON.stringify(v) === JSON.stringify(want), v); };
  // A large picture with some noise, as a photo is.
  const photo = await t.js(`(async()=>{const c=new OffscreenCanvas(3000,2000),g=c.getContext('2d'),l=g.createLinearGradient(0,0,3000,2000);l.addColorStop(0,'#8fb7a4');l.addColorStop(1,'#d8c9a0');g.fillStyle=l;g.fillRect(0,0,3000,2000);for(let i=0;i<9000;i++){g.fillStyle='hsl('+i*7%360+' 30% 55% / .3)';g.beginPath();g.arc(i*331%3000,i*577%2000,20+i%70,0,7);g.fill()}const b=new Uint8Array(await(await c.convertToBlob({type:'image/jpeg',quality:.95})).arrayBuffer());let s='';for(let i=0;i<b.length;i+=9000)s+=String.fromCharCode(...b.subarray(i,i+9000));return btoa(s)})()`), file = w.dir + '/photo.jpg', raw = Buffer.from(photo, 'base64');
  writeFileSync(file, raw); await t.open('[]');
  let files = [file];
  await t.c('Page.setInterceptFileChooserDialog', { enabled: true });
  const choose = async (click) => { const before = await t.js(`document.querySelectorAll('.nt>input[type=file]').length`); await click(); await w.until('it asks for files', () => t.js(`document.querySelectorAll('.nt>input[type=file]').length>${before}`)); const { root } = await t.c('DOM.getDocument', { depth: -1 }), { nodeId } = await t.c('DOM.querySelector', { nodeId: root.nodeId, selector: '.nt>input[type=file]' }); await t.c('DOM.setFileInputFiles', { files, nodeId }); };
  await choose(() => t.click(t.button('New note with a picture', '.nt-write')));
  await w.until('a chosen picture is in a new note', () => t.is('a.board.notes[0]?.media.length===1'), 8000);
  const size = await t.is('(()=>{const m=a.board.notes[0].media[0];return [m.w,m.h,a.board.pics.get(m.pic).bytes.length,a.board.pics.get(m.pic).type]})()');
  w.check('and much smaller', size[0] === 1280 && size[1] === 853 && size[2] < 400e3 && size[3] === 'image/jpeg', [raw.length, ...size]); w.say(`a picture of ${(raw.length / 1e6).toFixed(1)} MB is kept as ${Math.round(size[2] / 1e3)} kB`);
  w.check('it is said once', await t.js(`document.querySelector('.nt-says').textContent.includes('made smaller')`));
  await t.type('With a picture'); await sleep(250); await t.shot('picture-note'); await t.click('.nt-see'); await sleep(250); await t.shot('picture-large'); await t.type('A field'); await t.key('Enter'); await same('what is in it', () => t.is('a.board.notes[0].media[0].alt'), 'A field'); await t.key('Escape'); await sleep(260);
  const paste = (n) => t.js(`(async()=>{const c=new OffscreenCanvas(60,40),g=c.getContext('2d');g.fillStyle='hsl(${n * 50} 50% 50%)';g.fillRect(5,5,30,30);const d=new DataTransfer();d.items.add(new File([await c.convertToBlob()],'x.png',{type:'image/png'}));(document.querySelector('.nt-edit')||document.body).dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`);
  await paste(1); await w.until('a pasted picture begins a note', () => t.is('a.board.notes.length===2&&a.board.notes[0].media.length===1')); await paste(2); await paste(3); await paste(3); await w.until('three of them', () => t.is('a.board.notes[0].media.length===3')); await sleep(200); w.check('the same one is there once', await t.is('a.board.notes[0].media.length===3'));
  await t.click(t.button('Remove the picture', '.nt-one')); await same('one is removed', () => t.is('w.note.media.length'), 2); await t.key('z', CTRL); await same('undo', () => t.is('w.note.media.length'), 3); await t.key('Escape'); await sleep(250); await t.shot('pictures');
  // Drawing.
  await t.click(t.button('New drawing', '.nt-write')); await w.until('the sheet', () => t.is('!!w?.pen')); await sleep(220);
  const b = await t.js(`(()=>{const r=document.querySelector('.nt-sheet svg').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`), at = (x, y) => [b[0] + b[2] * x, b[1] + b[3] * y];
  const line = async (...p) => { await t.mouse('mouseMoved', ...at(...p[0])); await t.mouse('mousePressed', ...at(...p[0])); for (let i = 1; i < p.length; i++) for (let k = 1; k <= 8; k++) await t.mouse('mouseMoved', ...at(p[i - 1][0] + (p[i][0] - p[i - 1][0]) * k / 8, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k / 8), { buttons: 1, button: 'left' }); await t.mouse('mouseReleased', ...at(...p[p.length - 1])); };
  const strokes = () => t.is('w.note.media[0]?.strokes.length||0');
  await line([.2, .7], [.4, .3], [.6, .7]); await t.click(t.button('Red', '.nt-pens')); await t.click(t.button('Thick', '.nt-pens')); await line([.3, .5], [.5, .5]); await t.click(t.button('Blue', '.nt-pens')); await line([.7, .2], [.9, .2]);
  await same('three strokes', strokes, 3); await t.shot('drawing'); await t.key('z', CTRL); await same('undo', strokes, 2); await t.key('y', CTRL); await same('redo', strokes, 3);
  await t.key('e'); await line([.8, .1], [.8, .3]); await same('the rubber takes a stroke away', strokes, 2); await t.key('Escape'); w.check('Escape goes back to the note', await t.is('!!w&&!w.pen')); await t.type('Drawn'); await sleep(200); await t.shot('drawn'); await t.key('Escape'); await sleep(260);
  // A takeout of Google Keep.
  const keep = (o) => JSON.stringify({ color: 'DEFAULT', isTrashed: false, isPinned: false, isArchived: false, title: '', userEditedTimestampUsec: 17e14, createdTimestampUsec: 16e14, ...o });
  const zip = await (await Zip.zip([['Takeout/Keep/A.json', keep({ title: 'From Keep', textContent: 'hello', attachments: [{ filePath: 'p.jpg', mimetype: 'image/jpeg' }] })], ['Takeout/Keep/p.jpg', raw], ['Takeout/Keep/B.json', keep({ title: 'List', listContent: [{ text: 'x', isChecked: true }, { text: 'y', isChecked: false }], labels: [{ name: 'Home' }] })]].map(([name, data]) => ({ name, data })))).arrayBuffer();
  files = [w.dir + '/takeout.zip']; writeFileSync(files[0], Buffer.from(zip));
  const bring = async () => { await t.click(t.button('More', '.nt-bar')); await t.click(t.button('Bring notes in', '.nt-pop')); await sleep(200); await choose(() => t.click(t.button('Choose files', '.nt-ask'))); };
  await t.click(t.button('More', '.nt-bar')); await t.click(t.button('Bring notes in', '.nt-pop')); await sleep(220); await t.shot('bring'); await t.key('Escape');
  await bring(); await w.until('a takeout comes in', () => t.js(`document.querySelector('.nt-says').textContent.includes('2 notes added')`), 9000); await same('with its picture and label', () => t.is(`a.board.notes.filter(n=>n.title==='From Keep'&&n.media.length===1).length+' '+a.board.notes.find(n=>n.title==='List').labels.map(l=>a.board.labels.get(l))`), '1 Home');
  await bring(); await w.until('but not twice', () => t.js(`document.querySelector('.nt-says').textContent.includes('here already')`), 9000); await t.shot('brought');
  // Out again.
  await t.click(t.button('More', '.nt-bar')); await t.click(t.button('Save as a zip with pictures', '.nt-pop')); const out = w.dir + '/Test.zip'; await w.until('a zip', () => existsSync(out)); await sleep(150); const back = N.format.read(await N.imports.zip(new Uint8Array(readFileSync(out)), 'x')); w.check('everything is in it', back.notes.length === 5 && back.notes.filter((n) => n.media.length).length === 3, back.notes.map((n) => [n.title, n.media.length]));
  // What fills a board.
  await t.js(`(()=>{const a=Notes.now();a.weight=()=>16e6-100})()`); await paste(5); await w.until('a full board says so', () => t.js(`document.querySelector('.nt-says').textContent.includes('This board is full')`)); await t.key('Escape'); await sleep(100);
  // Damaged, hostile and unknown files.
  await t.js(`Notes.page.show(new TextEncoder().encode('{"alnotes":1}\\n{"id":'),'Bad')`); await w.until('a damaged file is a message', () => t.js(`document.querySelector('.nt-broken')?.textContent.includes('damaged')`)); await t.shot('broken');
  await t.js(`Notes.page.show(new TextEncoder().encode('{"alnotes":1,"labels":[["l","<img src=x onerror=boom()>"]]}\\n{"id":"a","title":"<script>boom()</script>","color":"x\\\\" onclick=\\\\"boom()","body":[["a",[["<b>",{"link":"javascript:boom()"}]],{"is":"zz"}]],"labels":["l"],"media":[{"draw":"d","w":10,"h":10,"strokes":["ink\\\\"><script> 4 1 1"]},{"id":"q","sound":1}]}\\n\\n'),'Hostile')`); await w.until('a hostile one is only text', () => t.js(`document.querySelector('.nt-card h3')?.textContent==='<script>boom()</script>'&&!document.querySelector('.nt script,.nt .nt-card img,.nt-card a')`)); await t.key('ArrowDown'); await t.key('Enter'); await sleep(250); w.check('also when it is open', await t.js(`document.querySelector('.nt-edit').textContent==='<b>'&&!document.querySelector('.nt-note script,.nt-note a')`));
});
