// A PDF on two computers with a real host behind them.
import { live, sleep } from './live.mjs';
import { Pdf, tools } from '../pdf/tests/lib.mjs';
const secret = tools.locked(tools.pdf([], 'BT /F1 20 Tf 72 700 Td (The river runs behind the mill) Tj ET', '/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>'), { r: 6, user: 'open it', owner: 'owner' });
await live('pdf', +process.env.PORT || 7437, async (w) => {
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
  // a file with a password
  if (secret) {
    const G = `[...S.files.values()].find((f)=>cur(f)?.name==='Secret.pdf')`, held = (p, v = `cur(${G})`) => p.js(`(async()=>{const b=await bytesOf(${G},${v});return btoa(Array.from(b,(c)=>String.fromCharCode(c)).join(''))})()`).then((t) => new Uint8Array(Buffer.from(t, 'base64'))), as = (x, y) => x.length === y.length && x.every((q, i) => q === y[i]), ask = '.alpdf-password input';
    await a.js(`addReal([new File([Uint8Array.from(atob('${Buffer.from(secret).toString('base64')}'),(c)=>c.charCodeAt(0))],'Secret.pdf')])`); await a.safe(); await w.until('the locked one is on both', () => b.js(`!!${G}`));
    await w.until('Drive shows a lock', () => a.js(`!!document.querySelector('.thumb .sheet .lock')`)); await a.shot('pdf-lock'); w.check('and has no words of it', (await a.js(`bytesOf(${G},cur(${G})).then((b)=>Pdf.text(b))`)) === '');
    const versions = await a.js(`${G}.v.length`); await a.js(`view(${G}),1`); await w.until('it asks for the password', () => a.js(`document.activeElement===document.querySelector('${ask}')`)); await sleep(300); await a.shot('pdf-asks');
    await a.type('open it'); await a.key('Enter'); await w.until('and opens', () => a.js(`!!${there}`)); await sleep(1200); await shut(a); await a.safe(); w.check('looking at it saves nothing', (await a.js(`${G}.v.length`)) === versions && as(await held(a), secret));
    await a.js(`view(${G}),1`); await w.until('it asks again the next time', () => a.js(`!!document.querySelector('${ask}')`)); await a.type('open it'); await a.key('Enter'); await w.until('and opens again', () => a.js(`!!${there}`)); await sleep(400);
    await a.click('[data-tool=text]'); await w.until('it says what a change means', () => a.js(`/saved without a password/.test(document.querySelector('.alpdf-box[open]')?.textContent)`)); await a.click('.alpdf-box[open] .solid'); await sleep(150); await a.click('[data-tool=text]');
    await a.mouse('mousePressed', 500, 480); await a.mouse('mouseReleased', 500, 480); await sleep(200); await a.type('Seen by Ann'); await a.key('Escape'); await a.key('Escape'); await w.until('and that it has none now', () => a.js(`/no longer has a password/.test(document.querySelector('.alpdf-notices')?.textContent)`)); await a.shot('pdf-open-now');
    await shut(a); await a.safe(); await w.until('the other computer has it without a password', async () => { const t = await held(b); return !Pdf.raw(t).includes('/Encrypt') && (await Pdf.text(t)).includes('Seen by Ann') && (await Pdf.text(t)).includes('river'); });
    w.check('the one with the password is an older version', as(await held(b, `${G}.v[0]`), secret)); w.check('nothing kept the password', !(await a.js(`JSON.stringify({...localStorage})+document.documentElement.outerHTML`)).includes('open it'));
  } else console.log('left out: libqpdf isn’t here, so no file with a password');
  // a draft of it
  await a.safe(); await open(a); await a.js(`Object.defineProperty(cur(${F}),'size',{value:6e6,configurable:true}),1`);
  await a.click('[data-tool=text]'); const [u, v] = [400, 540]; await a.mouse('mousePressed', u, v + 60); await a.mouse('mouseReleased', u, v + 60); await sleep(200); await a.type('Before the crash'); await a.key('Escape');
  await w.until('a draft is kept', async () => (await a.js(`document.querySelector('.saves').textContent`)) === 'Draft saved on this computer', 12000);
  w.quiet = /./; await A.quit(true); await sleep(300); const A2 = await w.browser(A.prof), a2 = await A2.window(); await a2.ready();
  await w.until('and is back after a crash', async () => (await words(a2)).includes('Before the crash')); await a2.safe(); await w.until('on the other one too', async () => (await words(b)).includes('Before the crash'));
});
