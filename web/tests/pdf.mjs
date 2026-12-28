// A PDF on two computers with a real host behind them.
import { live, sleep } from './live.mjs';
await live('pdf', 7437, async (w) => {
  const F = `[...S.files.values()].find((f)=>cur(f)?.name==='Lease.pdf')`, words = (p) => p.js(`(async()=>{const f=${F};return f&&cur(f).ver?Pdf.text(await bytesOf(f,cur(f))):''})()`), shut = (p) => p.js(`document.querySelector('dialog.viewer').leave(true)`);
  const page = 'dialog.viewer .alpdf canvas', there = `document.querySelector('${page}')`, open = async (p) => { await p.js(`view(${F}),1`); await w.until('it opens', () => p.js(`!!${there}`)); await sleep(500); };
  // Writes on the first page as the program does, without the program.
  const put = (p, text, y) => p.js(`(async()=>{const f=${F},k=new Pdf.Book(await bytesOf(f,cur(f)));k.do('',(t)=>Pdf.addMark(t,k.doc.pages[0].ref,{kind:'text',rect:[90,${y},260,${y}+20],text:'${text}',color:[0]}));const n=k.bytes();change([[f,{body:holding(Pdf,n),size:n.length}]],'edited');return true})()`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.js(`addReal([new File([Pdf.sample({title:'Lease',paras:['The rent is due on the first.']})],'Lease.pdf')])`); await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it', async () => (await words(b)).includes('rent'));
  await open(a); await open(b); await a.shot('pdf-open');
  // one writes, the other sees it
  await a.click('[data-tool=text]'); const [x, y] = [400, 480]; // the page is taller than the window
  await a.mouse('mousePressed', x, y); await a.mouse('mouseReleased', x, y); await sleep(200); await a.type('Ask about the shed'); await a.key('Escape'); await a.key('Escape');
  await w.until('what was written comes to the other one', async () => (await words(b)).includes('shed'), 15000);
  await w.until('and shows there', () => b.js(`Pdf.text(document.querySelector('dialog.viewer').program.bytes()).then((t)=>t.includes('shed'))`), 5000); await b.shot('pdf-two');
  await shut(a); await shut(b); await a.safe(); await b.safe();
  // both change it at once
  w.check('changed on both', (await Promise.all([put(a, 'Paid in May', 500), put(b, 'Paid in June', 440)])).every(Boolean));
  await w.until('both notes are in it on both', async () => { const l = [await words(a), await words(b)]; return l.every((t) => ['rent', 'shed', 'May', 'June'].every((s) => t.includes(s))); }, 20000);
  w.check('in one file', (await a.names()).join() === 'Lease.pdf' && (await b.names()).join() === 'Lease.pdf', await a.names());
  // a draft of it
  await a.safe(); await open(a); await a.js(`Object.defineProperty(cur(${F}),'size',{value:6e6,configurable:true}),1`);
  await a.click('[data-tool=text]'); const [u, v] = [400, 540]; await a.mouse('mousePressed', u, v + 60); await a.mouse('mouseReleased', u, v + 60); await sleep(200); await a.type('Before the crash'); await a.key('Escape');
  await w.until('a draft is kept', async () => (await a.js(`document.querySelector('.saves').textContent`)) === 'Draft kept on this computer', 12000);
  w.quiet = /./; await A.quit(true); await sleep(300); const A2 = await w.browser(A.prof), a2 = await A2.window(); await a2.ready();
  await w.until('and is back after a crash', async () => (await words(a2)).includes('Before the crash')); await a2.safe(); await w.until('on the other one too', async () => (await words(b)).includes('Before the crash'));
});
