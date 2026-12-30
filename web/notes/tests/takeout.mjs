// A takeout that is larger than one board: what is asked, what comes in, what is counted, stopping, and undo.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { live, sleep, CTRL } from './live.mjs';
const need = createRequire(import.meta.url), Zip = need('../../zip.js'), N = need('../convert.js');
await live('takeout', 7808, async (w) => {
  const t = await w.window({}), dialog = () => t.js(`document.querySelector('.nt-ask')?.textContent||''`), says = (s) => t.js(`(document.querySelector('.toast')?.textContent||'').includes(${JSON.stringify(s)})`);
  const keep = (o) => JSON.stringify({ color: 'DEFAULT', isTrashed: false, isPinned: false, isArchived: false, title: '', userEditedTimestampUsec: 17e14, ...o });
  // Photos with a lot of noise, so that they stay large after they were made smaller.
  const photos = await t.js(`(async()=>{const out=[];for(let k=0;k<3;k++){const c=new OffscreenCanvas(1280,1280),g=c.getContext('2d'),d=g.createImageData(1280,1280);let s=k+1;for(let i=0;i<d.data.length;i++){s=(s*1103515245+12345)&0x7fffffff;d.data[i]=i%4===3?255:s>>16&255}g.putImageData(d,0,0);const b=new Uint8Array(await(await c.convertToBlob({type:'image/jpeg',quality:.9})).arrayBuffer());let x='';for(let i=0;i<b.length;i+=30000)x+=String.fromCharCode(...b.subarray(i,i+30000));out.push(btoa(x))}return out})()`);
  const raw = photos.map((x) => Buffer.from(x, 'base64')), COUNT = 45, files = [['Takeout/Photos/other.json', keep({ title: 'not from Keep' })]];
  // Bytes after the end of a JPEG change nothing on it, but make it another file.
  for (let i = 0; i < COUNT; i++) files.push([`Takeout/Keep/${i}.json`, keep({ title: `Note ${i}`, textContent: 'text', createdTimestampUsec: 16e14 + i * 1e9, attachments: [{ filePath: `p${i}.jpg`, mimetype: 'image/jpeg' }] })], [`Takeout/Keep/p${i}.jpg`, Buffer.concat([raw[i % 3], Buffer.from([i])])]);
  files.push(['Takeout/Keep/gone.json', keep({ title: 'Without its picture', createdTimestampUsec: 15e14, attachments: [{ filePath: 'gone.jpg' }] })]);
  const zip = Buffer.from(await (await Zip.zip(files.map(([name, data]) => ({ name, data })))).arrayBuffer()), whole = w.dir + '/takeout.zip', half = w.dir + '/half.zip', tgz = w.dir + '/takeout.tgz';
  writeFileSync(whole, zip); writeFileSync(half, zip.subarray(0, zip.length >> 1)); writeFileSync(tgz, 'x'); w.say(`a takeout of ${(zip.length / 1e6).toFixed(0)} MB with ${COUNT} pictures`);
  // The pictures in this test are only a few different ones, so each gets a mark of its own when it is made smaller.
  await t.js(`(()=>{let n=0;const real=Notes.imports.shrink||null;const old=Notes.format.nameOf;const seen=new WeakMap();Notes.format.nameOf=(b)=>{if(!seen.has(b))seen.set(b,old(b)+(n++));return seen.get(b)}})()`).catch((e) => w.say(e.message));
  await t.c('Page.setInterceptFileChooserDialog', { enabled: true });
  const bring = async (...paths) => { const n = await t.js(`document.querySelectorAll('.nt>input[type=file]').length`); await t.click(t.button('More', '.nt-bar')); await t.click(t.button('Import notes', '.nt-pop')); await sleep(200); await t.click(t.button('Choose files', '.nt-ask')); await w.until('it asks for files', () => t.js(`document.querySelectorAll('.nt>input[type=file]').length>${n}`)); const { root } = await t.c('DOM.getDocument'), { nodeIds } = await t.c('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '.nt>input[type=file]' }); await t.c('DOM.setFileInputFiles', { files: paths, nodeId: nodeIds.at(-1) }); };
  const start = async (o) => { await t.open(`[{title:'Mine',body:[say('here before')]}]`); await t.js('window.made=[]'); if (o) await t.is(`(Object.assign(a.options,${o}),1)`); };
  const add = `{add:async(b,name)=>{window.made.push([name,Notes.format.read(b).notes.length,b.length])}}`;
  await start(add);
  await bring(half); await w.until('a file that was cut off says so', () => says('download it again')); await bring(tgz); await w.until('a .tgz says what to do', () => says('Export from Google as .zip'));
  await bring(whole); await w.until('it says how far it is', () => says('%'), 9000); await t.click(t.button('Stop', '.toast')); await sleep(500); w.check('it can be stopped', await t.is('a.board.notes.length===1&&!document.querySelector(".nt-ask")'));
  await w.until('and is ready again', () => t.is('!a.reading'));
  await bring(whole); await w.until('it asks', async () => (await dialog()).includes('More than one board can have'), 50000); const asked = await dialog(); w.say(asked); await sleep(200); await t.shot('takeout'); await t.look(true); await t.size(390, 780, true); await sleep(200); await t.shot('takeout-phone'); await t.size(1360, 860); await t.look(false);
  w.check('it says how large they are, and what one board can have', /These notes take up \d+ MB with their pictures/.test(asked) && asked.includes('can have 16 MB')); w.check('nothing came in yet', await t.is('a.board.notes.length') === 1);
  await t.click(t.button('Cancel', '.nt-ask')); await sleep(300); w.check('Cancel leaves everything', await t.is('a.board.notes.length===1&&window.made.length===0'));
  // On several boards.
  await bring(whole); await w.until('it asks again', async () => (await dialog()).includes('More than one'), 50000); await sleep(200); await t.key('Enter'); await w.until('the others are made', () => t.js('window.made.length>0')); await sleep(400);
  const made = await t.js('window.made'), mine = await t.is('a.board.notes.length'), weight = await t.is('Notes.format.write(a.board).length'); w.say(JSON.stringify([mine, weight, made]));
  w.check('all notes are somewhere', mine - 1 + made.reduce((n, x) => n + x[1], 0) === COUNT + 1, [mine, made]); w.check('no board is larger than it can be', [weight, ...made.map((x) => x[2])].every((n) => n < 16.2e6)); w.check('with a name each', made.every((x, i) => x[0] === `Test ${i + 2}.alnotes`), made);
  w.check('it is said, with the picture that was missing', await says('46 notes added') && await says('beside this one') && await says('1 picture couldn’t be found'), await t.js(`document.querySelector('.toast')?.textContent`)); await t.shot('takeout-done');
  w.check('the newest are on this board', await t.is(`a.board.notes.some(n=>n.title==='Note 44')&&!a.board.notes.some(n=>n.title==='Note 0')`)); await t.key('z', CTRL); w.check('undo takes back what came onto this board', await t.is('a.board.notes.length') === 1);
  // Without pictures.
  await start(add); await bring(whole); await w.until('it asks', async () => (await dialog()).includes('More than one'), 50000); await sleep(200); await t.click(t.button('Without images', '.nt-ask')); await sleep(400); w.check('without pictures all are on this board', await t.is('a.board.notes.length') === COUNT + 2 && await t.js('window.made.length') === 0); w.check('and the pictures are counted', await says(`${COUNT} pictures left out`), await t.js(`document.querySelector('.toast')?.textContent`));
  // On a page of its own the other boards are files.
  await start(); await bring(whole); await w.until('it asks', async () => (await dialog()).includes('saved as files'), 50000); await sleep(200); await t.key('Enter'); const saved = () => readdirSync(w.dir).filter((f) => f.endsWith('.alnotes')); await w.until('the others are saved as files', () => saved().length > 0); await sleep(600); w.check('that can be opened', saved().every((f) => N.format.read(new Uint8Array(readFileSync(`${w.dir}/${f}`))).notes.length > 0), saved());
});
