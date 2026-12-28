import { live, sleep, F, media } from './live.mjs';
import { readFileSync, existsSync } from 'node:fs';
await live('media', 7410, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  for (const n of ['pic.jpg','doc.pdf','clip.webm','tone.wav']) if (existsSync(media(n))) await a.js(`addReal([new File([Uint8Array.from(atob('${readFileSync(media(n)).toString('base64')}'),c=>c.charCodeAt(0))],'${n}')]).then(()=>1)`);
  await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready();
  await w.until('a small picture', () => b.js(`!!${b.item('pic.jpg')}.querySelector('img')?.naturalWidth`)); w.check('it is small', await b.js(`${b.item('pic.jpg')}.querySelector('img').naturalWidth`) < 800);
  await b.shot('media-list');
  for (const [n, q] of [['pic.jpg', `$('dialog.viewer img')?.naturalWidth===1600`], ['doc.pdf', `!!$('dialog.viewer .alpdf canvas')`], ['tone.wav', `$('dialog.viewer video')?.readyState>=2`]]) {
    if (!existsSync(media(n))) continue;
    await b.click(b.item(n), { times: 2, wait: 500 }); await w.until(n + ' opens', () => b.js(q)); await sleep(1200); await b.shot('media-' + n); await b.key('Escape'); await b.js(`$('dialog.viewer [aria-label=Close]')?.click()`); await sleep(500);
  }
  // dropping a folder: the walk itself, with entries like a browser gives
  const got = await a.js(`(async()=>{const file=(n,x)=>({name:n,isFile:true,file:(ok)=>ok(new File([x],n))});const dir=(n,k)=>({name:n,isDirectory:true,createReader:()=>{let l=[k,[]];return{readEntries:(ok)=>ok(l.shift())}}});
    await addDropped({files:[],items:[{webkitGetAsEntry:()=>dir('Set',[file('a.txt','A'),dir('Deep',[file('b.txt','B')])])}]});return [...S.files.values()].map(f=>pathOf(f.id)).join('|')})()`); console.log(got);
  await w.until('a dropped folder arrives', () => b.js(`!!${F('b.txt')}&&cur(S.files.get(cur(${F('b.txt')}).parent)).name==='Deep'`));
});
