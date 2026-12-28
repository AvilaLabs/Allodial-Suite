// Random commands, the way hands give them, and then everything is undone and done again. node web/sheets/tests/hands.mjs [how many] [first seed]
import { live } from './live.mjs';

const N = +process.argv[2] || 50, FIRST = +process.argv[3] || 1;
await live('hands', 7554, async (w) => {
  const p = await w.window('sheets/');
  if (process.env.LOUD) p.on('Runtime.consoleAPICalled', (e) => console.log(e.args.map((a) => a.value).join(' ')));
  await w.until('it opens', () => p.js('page.shown.then(()=>!!page.now.program.sheet.view.grid.w)'));
  // The page does a few files at a time, so that one that hangs can be named.
  const all = { bad: [], n: 0, done: 0, merges: 0, kinds: 0 };
  for (let from = FIRST; from < FIRST + N; from += 5) { const out = await p.js(`(async()=>{
    const bad=[],count={};let done=0,merges=0,huge=0;const text=(b)=>new TextDecoder().decode(b);
    for(let seed=${from};seed<${Math.min(from + 5, FIRST + N)};seed++){
      let a=seed*2654435761>>>0;const R=()=>{a=Math.imul(a^(a>>>15),2246822519)+0x9e3779b9>>>0;return a/2**32},I=(n)=>Math.floor(R()*n),of=(l)=>l[I(l.length)];
      await page.show(Sheets.sample(),'Random');const S=page.now.program.sheet,v=S.view;
      const cell=()=>({r:I(26),c:I(8)}),choose=()=>{const k=I(12),p=cell(),q=cell();if(k===0)v.pickAt({what:'cols',c:p.c});else if(k===1)v.pickAt({what:'rows',r:p.r});else if(k===2){v.pick(p.r,p.c);v.pick(q.r,q.c,{add:true})}else if(k<7)v.pick(p.r,p.c);else{v.pick(p.r,p.c);v.stretch(Math.min(25,p.r+I(5)),Math.min(9,p.c+I(4)))}};
      const words=['12','3.5%','hello','=SUM(B5:B9)','=A1&"x"','2026-01-05','a\\nb','=SEQUENCE(2,2)','=E8*2','','=Rate+1',"'=x",'=SUMIF(A:A,"May",B:B)','=nope(','=B5:B7*2'];
      const does={type:()=>{v.begin({mode:'type',text:of(words)});for(let i=0;v.editing&&i<3;i++)v.commit({all:R()<.2});if(v.editing)v.cancel()},clear:()=>v.clear(),bold:()=>v.toggle('bold'),wrap:()=>v.toggle('wrap'),big:()=>v.style({size:of([null,18,24])}),fill:()=>v.style({fill:of([null,'#fbdcd8'])}),edges:()=>v.borders(of(['all','outer','inner','none','top']),'thin #000000'),join:()=>v.join(),
        insert:()=>v.insert(of(['rows','cols']),R()<.5,1+I(3)),remove:()=>{if(v.range.r2-v.range.r1<9||v.range.c2-v.range.c1<4)v.remove(v.range.r2-v.range.r1>99?'cols':v.range.c2-v.range.c1>99?'rows':of(['rows','cols']))},hide:()=>v.hide(of(['rows','cols']),R()<.6),resize:()=>v.resize(of(['rows','cols']),I(8),30+I(90)),fit:()=>v.fit(of(['rows','cols']),I(8)),freeze:()=>v.freeze(I(4),I(3)),
        sort:()=>{const a=v.sortable(v.at.c);v.sort(a,[{c:v.at.c,down:R()<.5}])},pull:()=>{const a=v.trimmed(v.range);if(v.ranges.length>1)return;const d=of([[I(4)+1,0],[0,I(3)+1],[-1,0]]);v.fill(a,{r1:Math.max(0,a.r1+Math.min(0,d[0])),r2:a.r2+Math.max(0,d[0]),c1:a.c1,c2:a.c2+d[1]},R()<.2)},down:()=>v.fillWith(of(['down','right'])),
        move:()=>{const a=v.trimmed(v.range),q=cell();v.move(v.sheet,a,v.sheet,q.r,q.c)},across:()=>{const a=v.trimmed(v.range),q=cell();v.move(v.sheet,a,of(v.book.sheets),q.r,q.c)},paste:()=>{if(v.ranges.length>1)return;const c={sheet:v.sheet.id,area:v.grown(v.trimmed(v.range)),rows:null,cut:false};choose();v.pasteOwn(c,v.range.r1,v.range.c1,of([{},{},{values:true},{looks:true}]))},table:()=>v.pasteCells([[{text:'1'},{text:'=B5'}],[{text:'x'},{text:'5%'}]]),
        filter:()=>S.toggleFilter(),rule:()=>{const s=v.sheet;if(s.filter)v.run([{t:'prop',s:s.id,what:'filter',v:{range:v.book.rangeOut(s,s.filter.range),columns:{[String(s.C.id(s.filter.range.c1+1))]:{when:['>'+I(5000)]}}}}])},sum:()=>{if(v.range.r1!==v.range.r2)v.sum()},chart:()=>S.addChart(),sheet:()=>S.on_new(),go:()=>v.go(of(v.book.sheets)),twin:()=>{if(v.book.sheets.length<5)S.twin(v.sheet)},drop:()=>{if(v.book.sheets.length>2)S.dropTab(of(v.book.sheets))},tabs:()=>S.moveTab(of(v.book.sheets),I(4)),name:()=>S.define('N'+I(3),Sheets.areaName(v.trimmed(v.range))),decimals:()=>v.decimals(of([1,-1])),plain:()=>v.plain(),
        other:async()=>{if(R()<.5)return;merges++;const base=v.base,o=Sheets.Book.open(base),t=of(o.sheets),l=[];for(let i=0;i<3;i++)l.push({t:'cell',s:t.id,r:t.R.id(I(26)),c:t.C.id(I(8)),e:'o'+I(99)});if(R()<.5)l.push({t:'insert',s:t.id,axis:'rows',ids:Sheets.between(t.R.slot(4),t.R.slot(5),1)});o.apply(l);o.run();await S.view.changed(o.bytes());clear=true;}};
      let clear=false,last='';const names=Object.keys(does);
      try{
        v.book.run();const first=text(v.book.bytes());let merged=false;
        for(let k=0;k<30;k++){const n=of(names);if(R()<.75)choose();last+=n+' ';if(${!!process.env.LOUD})console.log(seed,n,JSON.stringify(v.where()));count[n]=(count[n]||0)+1;clear=false;await does[n]();if(clear)merged=true;v.book.run();done++;v.grid.draw();
          if(v.book.sheets.some((q)=>q.rows.length>20000)){huge++;break} // a date typed as the years of the loan gives half a million rows, and that takes its time
         
          const b=v.book.bytes(),again=Sheets.Book.open(b);again.run();const t=text(again.bytes());if(t!==text(b)&&t.replace(/"(range|merged)":("[^"]*"|\\{[^}]*\\})/g,'')!==text(b).replace(/"(range|merged)":("[^"]*"|\\{[^}]*\\})/g,''))throw new Error('written differently once it was open');
          for(const s of v.book.sheets){const m=s.merged;for(let i=0;i<m.length;i++)for(let j=0;j<i;j++)if(m[i].r1<=m[j].r2&&m[i].r2>=m[j].r1&&m[i].c1<=m[j].c2&&m[i].c2>=m[j].c1)throw new Error('merged cells lie over each other')}
          if(!v.book.byId.has(v.sheet.id)||v.book.sheets.indexOf(v.sheet)<0)throw new Error('it shows a sheet that is gone');}
        if(v.book.sheets.some((q)=>q.rows.length>20000))continue;
        const end=text(v.book.bytes());while(v.undos.length)v.undo();v.book.run();if(!merged&&text(v.book.bytes())!==first)throw new Error('undoing everything doesn’t give the file it began with');
        while(v.redos.length)v.redo();v.book.run();if(!merged&&text(v.book.bytes())!==end)throw new Error('doing it all again gives something else');
      }catch(e){bad.push(seed+': '+e.message+' | '+last+' | '+(e.stack||'').split('\\n').slice(1,4).join(' '));}
      if(v.unsaved)await v.flush();
    }
    return {bad:bad.slice(0,8),n:bad.length,done,merges,huge,kinds:Object.keys(count).length};
  })()`).catch((e) => ({ bad: [`${from}: ${e.message}`], n: 1, done: 0, merges: 0, kinds: 0 })); all.bad.push(...out.bad); all.n += out.n; all.done += out.done; all.merges += out.merges; all.kinds = Math.max(all.kinds, out.kinds); if (/no answer/.test(out.bad[0])) break; }
  const out = all; out.bad.length = Math.min(out.bad.length, 8);
  w.say(`${out.done} commands of ${out.kinds} kinds in ${N} files, ${out.merges} times with something from somebody else`); w.same('nothing goes wrong', out.n, 0); for (const b of out.bad) w.say(b);
});
