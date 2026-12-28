// Whether the pages that were counted are the pages that are drawn, and the ones that are printed.
//   node web/docs/tests/pages.mjs [seed]
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { live, sleep } from './live.mjs';
const seed = +process.argv[2] || 3;

await live('pages', 7504, async (w) => {
  const t = await w.window(), { check, say } = w;
  await t.js(`{let s=${seed};window.rnd=(n)=>{s=(Math.imul(s,1103515245)+12345)>>>0;return (s>>>8)%n};window.pick=(l)=>l[rnd(l.length)];
    const W='the garden behind our house was made of gravel and nobody ever went there because it was hot extraordinarily long-lasting https://example.org/a/very/long/address/that/has/to/break/somewhere 日本語の文章です Straße 😀'.split(' ');
    window.words=(n)=>Array.from({length:n},()=>pick(W)).join(' ');
    window.make=(n,notes=true)=>{const F=Docs.format,id=F.newId,out=[],N=new Map();const P=(a,k)=>{const runs=[F.run(words(k))];if(rnd(5)===0)runs.push(F.run(' '+words(1+rnd(9)),F.look(pick([{b:1},{size:22},{code:1},{link:'https://e.org/'},{size:8},{up:'super'}]))));if(notes&&rnd(9)===0){const q=id();N.set(q,[F.para(id(),F.NORMAL,[F.run(words(rnd(6)===0?500+rnd(500):1+rnd(40)))])]);runs.push(F.run(F.OBJECT,F.PLAIN,F.thing({note:q})));runs.push(F.run(' '+words(1+rnd(30))))}return F.para(id(),F.shape(a),F.join(runs))};
      for(let i=0;i<n;i++){const k=rnd(40);if(k===0)out.push({id:id(),kind:'break'});else if(k<4){const c=1+rnd(4);out.push({id:id(),kind:'table',cols:Array.from({length:c},()=>({id:id(),w:50+rnd(200)})),rows:Array.from({length:1+rnd(12)},()=>({id:id(),cells:Array.from({length:c},()=>Array.from({length:1+rnd(2)},()=>P({},rnd(30)===0?600:rnd(14))))}))})}
        else out.push(P(pick([{},{},{},{style:'h1'},{style:'h2'},{style:'h3'},{style:'quote'},{style:'code'},{list:'bullet'},{list:'number',level:1},{list:'check'},{align:'justify'},{line:2.2},{style:'title'}]),k<30?1+rnd(90):rnd(6)))}
      return F.make({blocks:F.whole(out),notes:N})};
    // The same with everything that came later: pictures with text beside them, larger cells, headers, lists of contents, lines, equations, columns, styles.
    window.PNG={type:'image/png',bytes:Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAIAAAB1kpiRAAAAEUlEQVR4nGMQTPDHgxgGrzQATCItAX9aEX8AAAAASUVORK5CYII='),c=>c.charCodeAt(0))};
    window.more=(d)=>{const F=Docs.format,E=Docs.edit,id=F.newId,th=(o)=>F.run(F.OBJECT,F.PLAIN,F.thing(o));let blocks=d.blocks.flatMap(b=>{const k=rnd(14);
      if(b.kind==='table'){b={...b,a:F.table({head:rnd(2)||undefined,lines:pick([undefined,'rows','bands'])})};const R=b.rows,C=b.cols;if(rnd(2)&&R.length*C.length>1){const x=()=>[rnd(R.length),rnd(C.length)],[r,c]=x(),[q,z]=x(),at=(i,j)=>({id:R[i].cells[j][0].id,at:0}),q2=Math.min(R.length-1,r+rnd(3));const o=E.joinCells(F.make({blocks:[b,F.empty()]}),{a:at(Math.min(r,q2),Math.min(c,z)),h:at(Math.max(r,q2),Math.max(c,z))});b=o.doc.blocks[0]}return [b]}
      if(k===0)return [b,F.mark('rule')];if(k===1&&rnd(3)===0)return [F.mark('toc',{levels:1+rnd(3)}),b];
      if(b.kind==='p'&&k<5){const n=rnd(Math.min(200,F.length(b.runs))+1),o=k===2?{eq:pick(['a/b','x^2+1','sum_(i=1)^n i/2'])}:{pic:'pic',w:60+rnd(240),h:20+rnd(260),side:pick(['left','right',undefined]),...(rnd(4)?{}:{crop:[0.1,0.2,0,0]})};return [F.para(b.id,b.a,F.join(F.slice(b.runs,0,n),[th(o)],F.slice(b.runs,n)))]}
      return [b]});return {...d,blocks:F.whole(blocks),pics:new Map([['pic',PNG]]),page:{...d.page,...(rnd(3)?{}:{columns:2+rnd(2)})},styles:F.readStyles(rnd(3)?{}:{h1:{size:28,above:30},normal:{size:12.5,line:1.7},quote:{i:1}})}};
    // Draws every page and measures it.
    window.audit=()=>{const e=Docs.now(),L=e.layout,E=Docs.edit,F=Docs.format,bad=[];L.run();const seen=new Map();let worst=0;
      for(let n=0;n<L.pages.length;n+=8){const list=Array.from({length:8},(_,i)=>n+i).filter(i=>i<L.pages.length);e.draw(list);for(const i of list){const leaf=e.leaves.get(i),g=L.g,box=leaf.getBoundingClientRect(),end=box.top+(g.H-g.bottom)*e.scale;
        const flow=leaf.firstChild,last=flow.lastElementChild,feet=leaf.children[1];const y=last?last.getBoundingClientRect().bottom-box.top-g.top:0,want=L.bottom(L.pages[i].items);
        const slack=last?.classList.contains('para')&&!last.classList.contains('cut')?parseFloat(getComputedStyle(last).paddingBottom):last?.localName==='table'?0:last?.classList.contains('break')?40:last?.className==='toc'?12:0;
        const it=L.pages[i].items.at(-1),after=it?.cut?(L.pages[i].next?.cut?0:10):it?.b.kind==='table'?11:it?.end||0;
        if(!L.pages[i].items.some(x=>x.b.kind==='break')&&y-(want-after)>4&&(!it?.cut||y>g.h+1))bad.push(['height',i,y,want-after,last?.className]);
        worst=Math.max(worst,y-slack-g.h);if(y-slack>g.h+2&&L.pages[i].items.length>1)bad.push(['too low',i,y-slack,g.h,last.className]);
        if(feet){const f=feet.getBoundingClientRect();if(f.bottom>end+2||(last&&f.top<last.getBoundingClientRect().bottom-slack-1))bad.push(['notes',i,f.top,f.bottom,end])}
        for(const p of leaf.querySelectorAll('.para')){const l=seen.get(p.dataset.id)||[];l.push([p.from,p.to]);seen.set(p.dataset.id,l)}}}
      for(const p of E.places(e.doc).all){const b=E.blockAt(e.doc,p),long=F.length(b.runs),l=seen.get(b.id);if(p.story&&!l){bad.push(['no note',b.id]);continue}if(!l){bad.push(['gone',b.id,p]);continue}let at=0;for(const [a,z] of l){if(a!==at)bad.push(['hole',b.id,l]);at=z}if(at!==long)bad.push(['end',b.id,at,long])}
      window.worst=worst;
      e.draw(e.range());return {bad:bad.slice(0,6),n:bad.length,pages:L.pages.length}};
    window.same=()=>{const e=Docs.now(),L=e.layout;L.run();const box=document.createElement('div');box.className='docs-measure docs-text '+e.own;e.root.append(box);const M=new Docs.Layout(box,e.draws);M.set(e.doc,{});M.run();box.remove();const s=(l)=>l.pages.map(p=>JSON.stringify([p.items.map(x=>[x.i,x.from,x.to,x.r0,x.r1,x.end||0]),p.notes.map(x=>[x.id,x.parts.map(y=>[y.from,y.to])])]));const a=s(L),b=s(M);let i=0;while(i<a.length&&a[i]===b[i])i++;return i===a.length&&a.length===b.length?true:[i,a.length,b.length,a[i],b[i]]}}`);
  let pages = 0, wrong = [], apart = [];
  const t0 = Date.now();
  let docs = 0;
  for (; Date.now() - t0 < 26000 && docs < 80; docs++) {
    const n = [12, 40, 120][docs % 3];
    await t.js(`{let d=make(${n});d.page=pick([{size:'a4',margins:[25,25,25,25]},{size:'letter',margins:[15,30,20,20]},{size:'a4',wide:1,margins:[20,20,20,20]}]);${docs % 2 ? 'd=more(d);' : ''}Docs.page.show(Docs.format.write(d),'R')}`);
    for (let k = 0; k < 200 && !(await t.js(`!!Docs.now()?.layout?.pages.length&&Docs.now().doc.blocks.length>=${n}`)); k++) await sleep(20);
    const r = await t.js(`audit()`);
    pages += r.pages;
    if (r.n) wrong.push([docs, r]);
    for (let k = 0; k < 6; k++) {
      const s = await t.js(`(()=>{const e=Docs.now(),E=Docs.edit,p=pick(E.places(e.doc).all),b=E.blockAt(e.doc,p),at=rnd(Docs.format.length(b.runs)+1),c=E.caret(p.id,at);e.sel=E.inside(e.doc,c);
        const k=rnd(8);if(k<2)e.type(words(1+rnd(60)));else if(k===2)e.enter();else if(k===3){const q=pick(E.places(e.doc).all);if(q.story===p.story){e.sel=E.inside(e.doc,{a:{id:p.id,at:0},h:{id:q.id,at:0}});if(Math.abs(q.i-p.i)<12)e.apply(E.remove(e.doc,e.sel))}}else if(k===4)e.do('setStyle',pick(['h1','code','quote',undefined]));else if(k===5)e.undo();else if(k===6&&!p.story)e.do('addNote');else e.do('toggleList','bullet');if(${docs % 2}&&rnd(4)===0){const n=E.sectionOf(e.doc,pick(E.headings(e.doc))?.id);if(n)e.apply(E.moveSection(e.doc,e.sel,e.doc.blocks[n[0]].id,rnd(e.doc.blocks.length)))}return [k,same()]})()`);
      if (s[1] !== true) apart.push([docs, k, s]);
    }
    const again = await t.js(`audit()`);
    if (again.n) wrong.push([docs, 'after changes', again]);
  }
  say(`${docs} documents, ${pages} pages`);
  check('every page is drawn as it was counted, and every letter once', !wrong.length, wrong.slice(0, 3));
  check('counting on after a change gives the same pages as from the start', !apart.length, apart.slice(0, 2));

  // Printing.
  if (existsSync('/usr/bin/pdftotext')) for (const [size, wide, w0, h0] of [['a4', 0, 595, 842], ['letter', 0, 612, 792], ['a4', 1, 842, 595]]) {
    await t.js(`{const d=make(60);d.page={size:'${size}',${wide ? 'wide:1,' : ''}margins:[25,25,25,25]};d.header=['Report','','Draft'];d.footer=['','Page {page} of {pages}',''];d.first=1;Docs.page.show(Docs.format.write(d),'Print')}`);
    await sleep(400);
    const want = await t.js(`(()=>{const e=Docs.now();e.layout.run();return e.layout.pages.map(p=>p.items.filter(x=>x.b.kind==='p').map(x=>Docs.format.plain(Docs.format.slice(x.b.runs,x.from,x.to)).replaceAll('\\ufffc','')))})()`);
    const { data } = await t.c('Page.printToPDF', { preferCSSPageSize: true, printBackground: false });
    writeFileSync(w.dir + '/p.pdf', Buffer.from(data, 'base64'));
    if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/print-${size}${wide ? '-wide' : ''}.pdf`, Buffer.from(data, 'base64'));
    const info = execFileSync('/usr/bin/pdfinfo', [w.dir + '/p.pdf']).toString(), text = execFileSync('/usr/bin/pdftotext', ['-layout', w.dir + '/p.pdf', '-'], { maxBuffer: 1 << 26 }).toString().split('\f').slice(0, -1);
    const [, pw, ph] = /Page size:\s+([\d.]+) x ([\d.]+)/.exec(info);
    check(`printed on ${size}${wide ? ' sideways' : ''}`, Math.abs(pw - w0) < 2 && Math.abs(ph - h0) < 2, [pw, ph]);
    check('as many pages', text.length === want.length, [text.length, want.length]);
    // The order of the words in a PDF is a guess, so only how often each one is there is compared.
    // It leaves out a space here and there too.
    const count = (s) => (s.match(/[a-zß]{4,}/gi) || []).reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    const off = want.map((l, i) => { const have = (text[i] || '').replace(/[\u00ad\s]/g, ''); return [i, [...count(l.join(' '))].filter(([x, n]) => x.length < 13 && !/^(address|somewhere|example|break|that|very|long)$/.test(x) && have.split(x).length - 1 < n)]; }).filter(([, l]) => l.length);
    check('with the same text on each', off.length === 0, off.slice(0, 2));
    check('and the number, but not on the first', !text[0].includes('Page 1 of') && text[1].includes(`Page 2 of ${want.length}`) && text[1].includes('Report'), text[1].slice(-200));
    check('nothing is left behind', await t.js(`new Promise(r=>setTimeout(()=>r(!document.querySelector('.docs-print')),1200))`));
  }
});
