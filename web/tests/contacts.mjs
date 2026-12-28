// Contacts from the side bar, on two computers with a real host behind them.
import { live, sleep } from './live.mjs';
await live('contacts', 7425, async (w) => {
  const F = `[...S.files.values()].find((f)=>f.type==='contacts')`, words = (p) => p.js(`(async()=>{const f=${F};return f?Contacts.text(await bytesOf(f,cur(f))):''})()`);
  const card = (n, tel) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:${n}\r\nN:${n.split(' ').reverse().join(';')};;;\r\nTEL;TYPE=CELL:${tel}\r\nEND:VCARD\r\n`;
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.click('[data-own=contacts]'); await w.until('the side bar makes a book', () => a.js(`!!document.querySelector('dialog.viewer .program')&&document.querySelector('dialog.viewer .program').innerText.length>20`)); await sleep(500); await a.shot('contacts-new');
  const shut = (p) => p.js(`document.querySelector('dialog.viewer').leave?.(true)??document.querySelector('dialog.viewer').close()`);
  await shut(a); await w.until('it is one file', async () => (await a.names()).join() === 'Contacts.alcontacts'); await a.safe();
  await a.click('[data-own=contacts]'); await sleep(500); await shut(a); await sleep(300); w.check('and the next time it is the same one', (await a.names()).length === 1, await a.names());
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it', async () => (await b.names()).length === 1);
  const put = (p, n, tel) => p.js(`(async()=>{const f=${F},C=Contacts,more=await C.imports.vcf(new TextEncoder().encode(${JSON.stringify(card(n, tel))}),'x'),n=C.merge(C.blank(),await bytesOf(f,cur(f)),more);change([[f,{body:holding(C,n),size:n.length}]],'edited');return C.text(n)})()`);
  const both = await Promise.all([put(a, 'Ana Miller', '+1 555 0100'), put(b, 'Ben Stone', '+1 555 0101')]); w.check('somebody new on each', both[0].includes('Miller') && both[1].includes('Stone'), both);
  await w.until('both have both', async () => { const l = [await words(a), await words(b)]; return l[0] === l[1] && l[0].includes('Miller') && l[0].includes('Stone'); });
  w.check('in one file', (await a.names()).length === 1 && (await b.names()).length === 1, await a.names());
  await a.click('[data-own=contacts]'); await w.until('and both are in the list', () => a.js(`/Miller[^]*Stone/.test(document.querySelector('dialog.viewer').innerText)`)); await a.shot('contacts-open'); await shut(a);
  // a card file goes into a book of its own
  await a.add([['Phone.vcf', card('Cleo Ward', '+1 555 0102')]]); await a.js(`view([...S.files.values()].find((f)=>cur(f).name==='Phone.vcf'))`); await sleep(400); await a.click(a.text('Open in Contacts')); await w.until('a card file opens as well', () => a.js(`/Ward/.test([...document.querySelectorAll('dialog.viewer')].at(-1).innerText)`)); await shut(a);
});
