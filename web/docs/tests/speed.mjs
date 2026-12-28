// How long a document of 300 pages takes to open, and how long a letter takes to show in it.
//   node web/docs/tests/speed.mjs
import { live, sleep, CTRL } from './live.mjs';
import { readFileSync } from 'node:fs';

await live('speed', 7502, async (w) => {
  const t = await w.window(), { check, say } = w;
  say(`load of this computer: ${readFileSync('/proc/loadavg', 'utf8').split(' ').slice(0, 3).join(' ')}`);
  await t.js(`{const words='the garden behind our house was made of gravel and nobody ever went there because it was hot in summer and wet in winter so four families met one evening to talk about soil and trees and who would water them'.split(' ');
    let s=7;const r=(n)=>{s=(s*1103515245+12345)%2147483648;return s%n};const line=(n)=>Array.from({length:n},()=>words[r(words.length)]).join(' ');
    let md='';for(let i=0;i<2150;i++){if(i%12===0)md+='## '+line(4)+'\\n\\n';if(i%40===7)md+='| '+line(2)+' | '+line(3)+' |\\n| --- | --- |\\n'+Array.from({length:5},()=>'| '+line(5)+' | '+line(6)+' |\\n').join('')+'\\n';
      if(i%9===3)md+='- '+line(9)+'\\n- '+line(14)+'\\n- '+line(4)+'\\n\\n';md+=line(30+r(70))+(i%15===2?' **'+line(3)+'** and *'+line(2)+'*':'')+(i%30===5?'[^n'+i+']':'')+'\\n\\n'}
    for(let i=5;i<2150;i+=30)md+='[^n'+i+']: '+line(12)+'\\n';window.big=Docs.format.write({...Docs.read.markdown(md),footer:['','{page}','']})}`);
  const open = async () => t.js(`(async()=>{await Docs.page.show(Docs.blank(),'x');const t0=performance.now();await Docs.page.show(big,'Big');while(!Docs.now().layout?.pages?.length||!document.querySelector('.docs-leaf .para'))await new Promise(r=>requestAnimationFrame(r));
    await new Promise(r=>requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)}));const shown=performance.now()-t0;while(!Docs.now().layout.done)await new Promise(r=>setTimeout(r,5));return [Math.round(shown),Math.round(performance.now()-t0),Docs.now().layout.pages.length,Docs.format.countWords(Docs.text(big)),big.length]})()`);
  await open();
  const o = await open();
  say(`${o[2]} pages, ${o[3]} words, ${o[4]} bytes: readable after ${o[0]} ms, all pages counted after ${o[1]} ms`);
  check('300 pages', o[2] >= 290, o); check('it opens in about a second', o[0] < 1000, o);
  // From the key to the end of the frame that has the letter.
  await t.js(`{window.T=[];let a;addEventListener('beforeinput',()=>{a=performance.now()},true);addEventListener('beforeinput',()=>{const from=a,work=performance.now()-a;requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=()=>{T.push([work,performance.now()-from])};c.port2.postMessage(0)})});
    window.LONG=[];new PerformanceObserver((l)=>{for(const x of l.getEntries())LONG.push(Math.round(x.duration))}).observe({entryTypes:['longtask']});
    if(${!!process.env.WHO}){window.WHO={};const e=Docs.now();for(const [o,n] of [[e,'save'],[e,'show'],[e,'apply'],[e,'draw'],[e,'showSel'],[e.layout,'run'],[e.around,'refresh'],[e.around,'stateText'],[e.around,'cards'],[e.around,'nowHeading'],[e.around,'headings'],[Docs.edit,'words'],[Docs.format,'write'],[Docs.format,'read'],[Docs.merging,'docs'],[e,'reveal'],[e,'anchor'],[e,'resize'],[e.layout,'set'],[e,'base'],[Docs.edit,'places']]){const f=o[n];o[n]=function(...a){const t=performance.now();try{return f.apply(this,a)}finally{const d=performance.now()-t;WHO[n]=Math.max(WHO[n]||0,Math.round(d*10)/10)}}}}}`);
  await t.c('Performance.enable', { timeDomain: 'threadTicks' });
  const typing = async (name, place) => {
    await t.js(`{const e=Docs.now(),a=Docs.edit.places(e.doc).all.filter(p=>!p.story&&p.r===undefined);e.go({id:a[Math.floor((a.length-1)*${place})].id,at:20});T.length=0;LONG.length=0;window.WHO={}}`);
    await sleep(600);
    for (let i = 0; i < 70; i++) { await t.type('and so it goes on '[i % 18]); await sleep(8); }
    const [work, frame] = await t.js(`[0,1].map(k=>T.map(x=>x[k]).sort((a,b)=>a-b)).map(l=>[l[Math.floor(l.length/2)],l[Math.floor(l.length*.95)],l[l.length-1]].map(x=>Math.round(x*10)/10))`);
    say(`${name}: work for a letter ${work[0]} ms (95 of 100 under ${work[1]}, most ${work[2]}), until it's drawn ${frame[0]} ms (${frame[1]}, ${frame[2]})`);
    if (process.env.WHO) say(await t.js(`JSON.stringify([LONG,WHO])`));
    check(`${name}: a letter takes less than a frame`, work[0] < 16.7, work);
    // The clock on the wall also counts what other programs do. The time of the page's own thread doesn't, and has everything in it: our work, the layout and the drawing.
    const spent = async () => (await t.c('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000, each = [], none = [];
    for (let i = 0; i < 40; i++) { const a = await spent(); await sleep(40); none.push(await spent() - a); }
    for (let i = 0; i < 70; i++) { const a = await spent(); await t.type('and so it goes on '[i % 18]); await sleep(40); each.push(await spent() - a); }
    none.sort((a, b) => a - b); each.sort((a, b) => a - b);
    say(`${name}: ${each[35].toFixed(1)} ms of the processor for a letter with everything (95 of 100 under ${each[66].toFixed(1)}, most ${each[69].toFixed(1)}), ${none[20].toFixed(1)} without one`);
    check(`${name}: 95 of 100 letters cost less than 16 ms`, each[66] < 16, each.slice(60));
  };
  await typing('at the beginning', 0.002); await typing('in the middle', 0.5); await typing('at the end', 1);
  // The writing mode lays everything out again as one column. With a hundred notes, all but the sentence dim and the line in the middle it does the most it can.
  const into = await t.js(`(async()=>{const e=Docs.now(),a=performance.now();e.around.write(true);await new Promise(r=>requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)}));return Math.round(performance.now()-a)})()`); say(`into the writing mode ${into} ms`); check('into the writing mode in less than half a second', into < 500, into); await sleep(1500);
  await typing('writing mode, in the middle', 0.5);
  await t.js(`{const e=Docs.now(),F=Docs.format,cards=new Map(),b=e.doc.blocks;for(let i=0;i<100;i++){const c=F.card({id:'n'+i,at:b[Math.floor(b.length/2)-50+i].id,x:24,edge:'end',y:0,text:'note '+i});cards.set(c.id,c)}e.changed(F.write({...e.doc,cards,seen:{...e.doc.seen,x9:1}}));e.around.writeLook({dim:'sentence',middle:true,count:true})}`); await sleep(1500);
  check('the notes are there', await t.js(`Docs.now().doc.cards.size`) === 100);
  await typing('writing mode, with everything on', 0.5);
  const out = await t.js(`(async()=>{const e=Docs.now(),a=performance.now();e.around.write(false);await new Promise(r=>requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)}));return Math.round(performance.now()-a)})()`); say(`out of it ${out} ms`); await sleep(1500);
  const step = async (name, js) => { const ms = await t.js(`(()=>{const e=Docs.now(),a=performance.now();${js};const b=performance.now()-a;document.body.offsetHeight;return Math.round(b*10)/10})()`); say(`${name} ${ms} ms`); return ms; };
  await t.js(`{const e=Docs.now(),a=Docs.edit.places(e.doc).all;e.go({id:a[30].id,at:5})}`);
  await step('Enter near the beginning', `e.enter()`);
  await step('undo', `e.undo()`);
  await step('everything bold', `{const s=e.sel;const a=Docs.edit.places(e.doc).all.filter(p=>!p.story);e.sel={a:{id:a[0].id,at:0},h:{id:a[a.length-1].id,at:0}};e.look('b')}`);
  await step('and back', `e.undo()`);
  if (process.env.WHO) { await t.js(`window.WHO={}`); await t.c('Profiler.enable'); await t.c('Profiler.start'); }
  await step('changes from somebody else', `{const d=Docs.edit.type(e.doc,Docs.edit.caret(e.doc.blocks[500].id,3),'theirs').doc;window.B=Docs.format.write({...d,seen:{...d.seen,x1:1}})};const a2=performance.now();e.changed(B)`);
  if (process.env.WHO) {
    const { profile: { nodes, samples, timeDeltas } } = await t.c('Profiler.stop'), own = new Map();
    samples.forEach((n, i) => own.set(n, (own.get(n) || 0) + timeDeltas[i] / 1000));
    say(nodes.filter((n) => own.get(n.id) > 4).sort((a, b) => own.get(b.id) - own.get(a.id)).map((n) => `${n.callFrame.functionName}:${n.callFrame.lineNumber + 1} ${Math.round(own.get(n.id))}`).join(', '));
  }
  await t.key('f', CTRL); await step('finding a word that is in it everywhere', `e.around.find.words.value='garden';e.around.look(true)`); await t.key('Escape');
  await step('scrolling to the middle', `e.scroller.scrollTop=e.scroller.scrollHeight/2;e.draw(e.range())`);
});
