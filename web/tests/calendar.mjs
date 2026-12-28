// One calendar on two computers with a real host behind them, and a file from another calendar.
import { live, sleep } from './live.mjs';
await live('calendar', 7430, async (w) => {
  const F = `[...S.files.values()].find((f)=>f.type==='calendar'&&!cur(f).gone)`, words = (p) => p.js(`(async()=>{const f=${F};return f?Calendar.text(await bytesOf(f,cur(f))):''})()`), shut = (p) => p.js(`document.querySelector('dialog.viewer').leave(true)`);
  const inside = (p, x) => p.js(`(document.querySelector('dialog.viewer .program')?.innerText||'').includes('${x}')`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.click('[data-own=calendar]'); await w.until('the side bar makes a calendar', () => a.js(`!!document.querySelector('dialog.viewer .program')?.querySelector('.alcal, [class*=alcal]')`)); await sleep(600); await a.shot('calendar-new');
  // Written by hand, as somebody would.
  await a.key('c'); await sleep(400); await a.type('Dentist tomorrow 15:00'); await sleep(200); await a.shot('calendar-type'); await a.key('Enter'); await sleep(300); await a.key('Escape');
  await w.until('what was typed is saved', async () => (await words(a)).includes('Dentist'), 15000); await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it', async () => (await words(b)).includes('Dentist'));
  await b.click('[data-own=calendar]'); await w.until('and its side bar opens the same one', () => inside(b, 'Dentist'));
  w.check('it didn’t make a second one', (await b.names()).length === 1, await b.names());
  // Both open. One brings in a file and the other shows it.
  const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const add = (p, uid, title) => p.js(`(async()=>{const f=${F},bytes=await Calendar.imports.ics(new TextEncoder().encode('BEGIN:VCALENDAR\\r\\nVERSION:2.0\\r\\nPRODID:-//x//y//EN\\r\\nBEGIN:VEVENT\\r\\nUID:${uid}\\r\\nDTSTAMP:20261201T000000Z\\r\\nDTSTART:${day}T170000Z\\r\\nDTEND:${day}T180000Z\\r\\nSUMMARY:${title}\\r\\nEND:VEVENT\\r\\nEND:VCALENDAR\\r\\n'),'x'),blank=Calendar.blank();const both=Calendar.merge(blank,await bytesOf(f,cur(f)),bytes);change([[f,{body:holding(Calendar,both),size:both.length}]],'edited');return 1})()`);
  await shut(b); await add(b, 'u1', 'Choir'); await w.until('the open one takes it in', () => inside(a, 'Choir'), 15000); await a.shot('calendar-open'); await shut(a);
  await Promise.all([add(a, 'u2', 'Swimming'), add(b, 'u3', 'Bakery')]); await w.until('changed on both, and both are in it', async () => { const l = [await words(a), await words(b)]; return l.every((x) => ['Dentist', 'Choir', 'Swimming', 'Bakery'].every((n) => x.includes(n))); });
  w.check('still one file', (await a.names()).length === 1 && (await b.names()).length === 1, await a.names());
  // A file of another calendar stays as it is, and beside it comes ours.
  await a.js(`(async()=>{const x=await Calendar.exports.ics(await bytesOf(${F},cur(${F})),'x');await addReal([new File([x],'Google.ics')])})()`); await w.until('an .ics file is there', async () => (await a.names()).includes('Google.ics'));
  await a.js(`view([...S.files.values()].find((f)=>cur(f).name==='Google.ics'))`); await sleep(400); await a.click(a.text('Open in Calendar')); await w.until('it opens as a calendar', async () => (await a.names()).includes('Google.alcal') && await inside(a, 'Choir'), 15000);
});
