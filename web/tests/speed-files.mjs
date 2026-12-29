// The files that speed.mjs opens. They are made in the page by the programs themselves, from words that mean nothing, and the
// same ones come out each time. A small Drive has what somebody has after a week, and a large one what somebody has after years.

/** What all of the makers use. */
const TOOLS = `{const W='the garden behind our house was made of gravel and nobody ever went there because it was hot in summer and wet in winter so four families met one evening to talk about soil and trees and who would water them'.split(' ');
  let s=7;const r=(n)=>{s=Math.imul(s^(s>>>15),2246822519)+0x9e3779b9>>>0;return s%n},line=(n)=>Array.from({length:n},()=>W[r(W.length)]).join(' ');
  window.Mk={r,line,put:(kind,name,bytes)=>add(kind,name,real.withFile(new Blob([bytes])),bytes.length)}}`;

const MAKERS = {
  doc: (n) => `{const {r,line,put}=Mk;let md='';for(let i=0;i<${n};i++){if(i%12===0)md+='## '+line(4)+'\\n\\n';if(i%40===7)md+='| '+line(2)+' | '+line(3)+' |\\n| --- | --- |\\n'+Array.from({length:5},()=>'| '+line(5)+' | '+line(6)+' |\\n').join('')+'\\n';
    if(i%9===3)md+='- '+line(9)+'\\n- '+line(14)+'\\n- '+line(4)+'\\n\\n';md+=line(30+r(70))+(i%15===2?' **'+line(3)+'** and *'+line(2)+'*':'')+(i%30===5?'[^n'+i+']':'')+'\\n\\n'}
    for(let i=5;i<${n};i+=30)md+='[^n'+i+']: '+line(12)+'\\n';put('doc',NAME+'.aldoc',Docs.format.write({...Docs.read.markdown(md),footer:['','{page}','']}))}`,
  sheet: (n) => `{const S=Sheets,book=S.Book.open(S.blank()),s=book.sheets[0],steps=[],cell=(r,c,t)=>{if(t[0]!=='=')return steps.push({t:'cell',s:'1',r,c,e:+t});const f=book.parse(t.slice(1),s,r,c);steps.push({t:'cell',s:'1',r,c,e:S.encode(f,'1',r,c,book.places),f})};
    for(let r=0;r<${n};r++){cell(r,0,String(r+1));cell(r,1,String((r*7919)%1000));cell(r,2,'=A'+(r+1)+'*2+$B$1');cell(r,3,'=SUM(A$1:A'+(r+1)+')');cell(r,4,'=IF(B'+(r+1)+'>500,C'+(r+1)+',ROUND(B'+(r+1)+'/3,2))')}book.apply(steps);book.run();Mk.put('sheet',NAME+'.alsheet',book.bytes())}`,
  deck: (n) => `{const {r,line,put}=Mk,F=Slides.format,X=Slides.edit;let d=F.make({});const l=[];for(let i=0;i<${n};i++){const s=X.newSlide(d,i?'content':'title');l.push({...s,objects:s.objects.map((o,k)=>({...o,text:F.text(k?[line(6),line(9),line(7),line(5)].join('\\n'):line(4))}))})}put('deck',NAME+'.'+Slides.ending,F.write({...d,slides:l}))}`,
  form: (n) => `{const {r,line,put}=Mk,d=Forms.sample(),all=Object.values(d.answers),q=Object.keys(all[0].in);for(let i=0;i<${n};i++){const a=structuredClone(all[i%all.length]);a.at=1.79e12+i*6e4;a.in[q[0]]=line(2)+' '+i;d.answers['many'+String(i).padStart(12,'0')]=a}put('form',NAME+'.'+Forms.ending,Forms.write(d))}`,
  note: (n) => `{const {r,line,put}=Mk,F=Notes.format;put('note',NAME+'.'+Notes.ending,F.write(F.make({labels:new Map(Array.from({length:12},(_,i)=>['l'+i,line(1)+i])),notes:Array.from({length:${n}},(_,i)=>F.note({id:'n'+i,title:r(4)?line(1+r(4)):'',pin:i%90===5?1:undefined,color:r(3)?undefined:F.COLOURS[r(8)],labels:r(3)?[]:['l'+r(12)],made:i+1,at:i+1,
    body:r(3)?Array.from({length:1+r(5)},()=>F.say(line(3+r(25)))):Array.from({length:2+r(12)},()=>F.say(line(1+r(5)),{is:'check',done:r(3)?0:1}))}))})))}`,
  contacts: (n) => `{const F=Contacts.format,A='Ana Bo Clara Dimitri Eva Farid Greta Hugo Ines Jonas Kaia Liam Mia Noor Otto Petra'.split(' '),B='berg lund mann stein ova ski sen feld ner dal'.split(' '),Z='Al Bar Cor Dan El Far Gru Hol Is Jen Kra Lin Mor Nor Ost Pet Ros Sal Tor Win'.split(' '),n=(k,m)=>(k*7919)%m,d=F.make();
    for(let i=0;i<${n};i++){const p=F.person({name:{first:A[n(i,16)],last:Z[n(i,20)]+B[n(i,10)]+i},tel:[{label:'mobile',value:'+49 17'+(1000000+n(i,8999999))}],mail:[{label:'home',value:'person'+i+'@example.org'}],star:i%50===0});d.people.set(p.id,p)}Mk.put('contacts',NAME+'.'+Contacts.ending,F.write(d))}`,
  calendar: (n) => `{const {r,line,put}=Mk,C=Calendar,b=new C.Book(C.blank()),l=[],home=b.home,first=C.dayOf(2027,1,1)-${Math.round(n / 5)};for(let i=0;i<${n};i++)l.push(['events','e'+i,C.cleanEvent({id:'e'+i,title:line(3),cal:home,at:C.wallText((first+r(${Math.ceil(n / 3)}))*1440+(32+r(40))*15),long:60,zone:'Europe/Berlin',...(i%40?{}:{repeat:'FREQ=WEEKLY'})})]);b.run('x',l);put('calendar',NAME+'.'+C.ending,b.bytes())}`,
  pdf: (n) => `{const {r,line,put}=Mk;put('pdf',NAME+'.pdf',Pdf.sample({title:line(3),paras:Array.from({length:6},()=>line(60)),more:Array.from({length:${n}-1},()=>[line(4),...Array.from({length:7},()=>line(55))])}))}`,
};
/** How many paragraphs, rows, slides, answers, notes, people, events and pages. */
export const SIZES = { doc: [36, 2150], sheet: [200, 20000], deck: [12, 200], form: [60, 5000], note: [60, 2000], contacts: [150, 5000], calendar: [200, 5000], pdf: [10, 500] };
export const [PICTURES, MAILS, FILES] = [10000, 50000, 200];

/** Pictures in one step, as a commit of ten thousand files is what bringing them in from somewhere else makes. Sixty are drawn, and each file has
 *  a few bytes of its own at the end, so that no two are the same. They are small, because the host keeps 64 KB for each. */
const pictures = (n) => `(async()=>{const some=[];for(let i=0;i<60;i++){const img=new Image();img.src=photo(i*7);await img.decode();const c=new OffscreenCanvas(1200,800);c.getContext('2d').drawImage(img,0,0,1200,800);some.push(await c.convertToBlob({type:'image/jpeg',quality:.6}))}
  const top=add('folder','Pictures',undefined,0),list=[];let t=Date.UTC(2026,10,14,15,20);
  for(let i=0;i<${n};i++){t-=(i%9?6e5:9e7);const d=new Date(t).toISOString().replace(/[-:]/g,'').slice(0,15).replace('T','_'),blob=new Blob([some[i%60],'picture '+i],{type:'image/jpeg'}),f={id:real.newId(),type:'image',v:[],sync:{state:'safe'}};S.files.set(f.id,f);list.push([f,{name:'IMG_'+d+'.jpg',parent:top.id,gone:false,body:real.withFile(blob),size:blob.size}])}
  await change(list,'added');render();return Math.max(...some.map((b)=>b.size))})()`;

/** A mailbox without a provider, so nothing is fetched. Words are as often as in a real language: a few everywhere, and many hardly ever. */
const mails = (n) => `(async()=>{let s=5;const roll=(n)=>{s=(s+0x6d2b79f5)|0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)%n},P=['ka','lo','mi','ter','san','du','pre','von','ing','est','ra','be','cu','no','fi','gal'],word=(n)=>{let s='';for(n+=17;n;n=Math.floor(n/16))s+=P[n%16];return s},some=(n)=>Array.from({length:n},()=>word(Math.floor(60000*(roll(1e6)/1e6)**4))).join(' ');
  const people=Array.from({length:900},(_,i)=>[word(i*7)+'@'+word(i%60)+'.example',word(i*3)+' '+word(i*5)]),pack=async(t)=>new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()),box=await new Mail.Box(Mail.drive.shelf.store,{wait:1e9}).open();
  box.keep('accounts','a:a',{added:1,name:'Ana',mail:'ana@example.org',user:'ana@example.org'});box.set('f:a/in',{raw:'INBOX',name:'INBOX',role:'inbox'});let last=null;const now=Date.now();
  for(let i=0;i<${n};i++){const text=some(40+roll(300)),f=people[Math.floor(900*(roll(1000)/1000)**2)],subject=some(3+roll(6)),key='k'+String(i).padStart(9,'0')+roll(1e9).toString(36),about={f:[f],t:[['ana@example.org','Ana']],s:subject,p:text.slice(0,160),i:key+'@'+f[0].split('@')[1],n:3000+i,d:now-(${n}-i)*9e5};if(i%3===0&&last)about.r=[last];last=about.i;
    box.add('a',{key,about,words:wordsOf([subject,...f,text].join(' ')),letter:await pack('From: '+f[1]+' <'+f[0]+'>\\r\\nTo: Ana <ana@example.org>\\r\\nSubject: '+subject+'\\r\\nContent-Type: text/plain; charset=utf-8\\r\\n\\r\\n'+text)});box.place('a','in',i+1,key,i%20?'s':'',null,{large:true});
    if((i+1)%2000===0){box.one.state.dirty=true;await box.save(true);window.said=(i+1)+' mails'}}
  box.one.state.dirty=true;await box.save(true);const all=box.mails.size;await box.close();return all})()`;

/** Long work is begun and then asked about, since the browser's protocol waits for an answer for only a moment. */
export async function long(t, js, say, ms = 1800e3) {
  await t.js(`{window.job={};window.said='';(${js}).then((v)=>{job.v=v??true},(e)=>{job.e=e.stack||String(e)});0}`);
  let was = '';
  for (const t0 = Date.now(); Date.now() - t0 < ms; ) {
    const [v, e, s] = await t.js('[job.v,job.e,said]');
    if (e) throw new Error(e);
    if (v) return v;
    if (s !== was) say?.(was = s);
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('it takes too long: ' + js.slice(0, 100));
}

/** Fills an empty Drive. `large` is the one of somebody who has used it for years. */
export async function fill(t, large, say) {
  const settled = () => long(t, `(async()=>{while([...S.files.values()].some((f)=>f.waiting||f.sync.state!=='safe'))await new Promise((r)=>setTimeout(r,200))})()`, say);
  await t.js(TOOLS);
  for (const [kind, sizes] of Object.entries(SIZES)) {
    if (!large) await t.js(`{const kind='${kind}',P=PROGRAMS[kind],b=P.of().blank();Mk.put(kind,'${kind} empty.'+P.ending,b);0}`);
    await long(t, `(async()=>{${MAKERS[kind](sizes[+large]).replaceAll('NAME', `'${kind} ${large ? 'large' : 'ordinary'}'`)}render()})()`, say);
    say(`${kind}: ${await t.js(`(()=>{const f=[...S.files.values()].findLast((f)=>f.type==='${kind}');return words.size(cur(f).size)})()`)}`);
    await settled();
  }
  await t.js(`{const f=add('folder','Texts',undefined,0);const was=S.folder;S.folder=f.id;for(let i=0;i<${FILES};i++){const x=Mk.line(20+i%50);add('text',Mk.line(2)+' '+i+'.txt',real.withText(x),x.length)}S.folder=was;render()}`);
  await settled();
  say(`pictures of at most ${await long(t, pictures(large ? PICTURES : 60), say)} bytes`);
  await settled();
  say(`${await long(t, mails(large ? MAILS : 400), say)} mails`);
  await settled();
}
