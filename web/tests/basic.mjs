import { live, sleep } from './live.mjs';
await live('basic', 7401, async (w) => {
  const A = await w.browser(), a = await A.window();
  await a.ready();
  await a.shot('live-empty');
  await a.add([['Notes.txt', 'milk and bread'], ['Big.bin', 2500000], ['Page.html', '<script>top.hacked=1</script>']]);
  await w.until('three files', async () => (await a.names()).length === 3);
  await a.safe();
  await a.shot('live-three');
  const mark = await a.js(`(()=>{const e=document.querySelector('.item .mark.safe'),r=e.getBoundingClientRect(),d=document.createElement('i');d.style.color='light-dark(#c4c4c4, #5a5a5a)';document.body.append(d);const gray=getComputedStyle(d).color;d.remove();return [Math.round(r.width),Math.round(r.height),getComputedStyle(e).color===gray].join()})()`);
  w.check('the mark for a safe file is small and gray', mark === '14,14,true', mark);
  const line = await a.js(`(()=>{const f=[...S.files.values()][0],was=f.sync;f.sync={state:'moving',p:0};status();const t=$('#foot .state').textContent;f.sync=was;status();return t})()`);
  w.check('with no server nothing is on its way', line === 'Saving…', line);
  await a.js(`(putBeside('sheet','Costs.alsheet',Sheets.blank(),null),putBeside('sheet','Plan.alsheet',Sheets.blank(),null),putBeside('doc','Plan.aldoc',Docs.blank(),null),1)`);
  const named = (await a.names()).join();
  w.check('our own endings are left off, unless two would look alike', named === 'Big.bin,Costs,Notes.txt,Page.html,Plan.aldoc,Plan.alsheet', named);
  await a.js(`remove([...S.files.values()].filter((f)=>['sheet','doc'].includes(f.type)).map((f)=>f.id))`); await a.safe();
  // the second window
  const b = await A.window();
  await b.ready();
  w.check('the second window shows the same', (await b.names()).join() === 'Big.bin,Notes.txt,Page.html', await b.names());
  // reload
  await a.load(); await a.ready();
  w.check('still there after a reload', (await a.names()).length === 3, await a.names());
  // another browser
  const B = await w.browser(), c = await B.window();
  await c.ready();
  await w.until('another browser shows the same', async () => (await c.names()).join() === 'Big.bin,Notes.txt,Page.html', 20000);
  // the bytes come back
  const sum = await c.js(`(async()=>{const f=[...S.files.values()].find(f=>cur(f).name==='Big.bin');const b=await real.open(f,cur(f));const u=new Uint8Array(await b.blob.arrayBuffer());return u.length===2500000&&u.every((x,i)=>x===((i*7+(i>>8))&255))})()`);
  w.check('the big one came back byte for byte', sum);
  // rename in one, seen in all
  await b.js(`(()=>{const f=[...S.files.values()].find(f=>cur(f).name==='Notes.txt');change([[f,{name:'Shopping.txt'}]],'renamed');render()})()`);
  await w.until('a new name in the other window', async () => (await a.names()).includes('Shopping.txt'));
  await w.until('a new name in the other browser', async () => (await c.names()).includes('Shopping.txt'), 15000);
  // open a text and read it
  await w.until('it has come to rest', () => c.js(`!${c.item('Shopping.txt')}.getAnimations({subtree:true}).length`));
  await c.click(c.item('Shopping.txt'), { times: 2, wait: 900 });
  await w.until('the text shows', () => c.js(`$('dialog.viewer textarea')?.value==='milk and bread'`));
  await c.shot('live-text');
  // write in it; the first window sees it
  await c.js(`$('dialog.viewer textarea').focus()`); await c.type(' and eggs');
  await a.click(a.item('Shopping.txt'), { times: 2, wait: 900 });
  await w.until('what was typed shows in the other browser', () => a.js(`$('dialog.viewer textarea')?.value.includes('eggs')`), 15000);
  await a.key('Escape'); await c.key('Escape'); await sleep(500);
  // delete a file, bring it back elsewhere
  await a.js(`remove([[...S.files.values()].find(f=>cur(f).name==='Big.bin').id])`);
  await w.until('deleted in the other browser', async () => !(await c.names()).includes('Big.bin'), 15000);
  await c.js(`go('deleted')`); await sleep(400); await c.shot('live-deleted');
  await c.js(`bringBack([[...S.files.values()].find(f=>cur(f).name==='Big.bin').id])`);
  await w.until('back in the first', async () => (await a.names()).includes('Big.bin'), 15000);
  w.check('nothing was let through', !(await a.js('window.hacked||0')));
});
