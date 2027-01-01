// Mail in Drive beside the other programs: the side bar, the calendar as a tab, an invitation, and names out of Contacts. The provider is
// the small one of Mail's own tests. Needs a build of Drive that may reach this computer, with the feature `tried`.
import { live, sleep } from './live.mjs';
import { Provider } from '../mail/tests/provider.mjs';
import { fill } from '../mail/tests/sample.mjs';
await live('mail', 7434, async (w) => {
  const p = await new Provider('gmail').start(w.port + 1, w.port + 2); fill(p);
  const app = 'Mail.drive.shown.open.app', ACCOUNT = { mail: 'ana@example.org', name: 'Ana Prado', user: 'ana@example.org', pass: 'abcd efgh ijkl mnop', imap: { host: 'localhost', port: w.port + 1, how: 'tls' }, smtp: { host: 'localhost', port: w.port + 2, how: 'tls' } };
  const words = (t) => t.js(`(async()=>{const f=[...S.files.values()].find((f)=>f.type==='calendar'&&!cur(f).gone);return f?Calendar.text(await bytesOf(f,cur(f))):''})()`), see = (t, s) => t.js(`document.querySelector('dialog.almail-viewer')?.innerText.includes(${JSON.stringify(s)})`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.js(`(async()=>{const b=await Contacts.imports.vcf(new TextEncoder().encode('BEGIN:VCARD\\r\\nVERSION:3.0\\r\\nFN:Quentin Rossi\\r\\nN:Rossi;Quentin;;;\\r\\nEMAIL:quentin@example.net\\r\\nEND:VCARD\\r\\n'));add('contacts','Contacts.'+Contacts.ending,holding(Contacts,b),b.length);render()})()`); await a.safe();
  await a.program('mail'); await w.until('the side bar opens Mail', () => a.js(`!!Mail.drive.shown&&${app}.box.ready`)); await sleep(400); await a.shot('mail-first');
  await a.js(`${app}.box.keep('accounts','a:a1',${JSON.stringify(ACCOUNT)})`); await w.until('the mail comes', () => a.js(`${app}.box.mails.size===46&&!${app}.sync.accounts.get('a1').filling`), 30000);
  // An invitation
  const button = (s, at = '.almail-pane') => `([...document.querySelectorAll('${at} button')].find((b)=>b.innerText.trim()==='${s}'))`;
  await a.click(`([...document.querySelectorAll('.almail-item')].find((e)=>e.innerText.includes('Plan the garden')))`);
  await w.until('an invitation is shown', () => see(a, 'Kitchen table')); w.check('nothing is in the calendar before that', !(await words(a)).includes('Plan the garden'));
  // Another invitation goes into the calendar while this one is already on the screen.
  await a.js(`(async()=>{const c=Mail.drive.shelf.calendar,had=await c.read()||Calendar.blank(),d=new Date(Date.now()+6*864e5).toISOString().slice(0,10).replaceAll('-',''),inv=Calendar.invitation(new TextEncoder().encode('BEGIN:VCALENDAR\\r\\nVERSION:2.0\\r\\nMETHOD:REQUEST\\r\\nBEGIN:VEVENT\\r\\nUID:other@example.com\\r\\nDTSTART:'+d+'T100000Z\\r\\nDTEND:'+d+'T110000Z\\r\\nSUMMARY:Choir\\r\\nORGANIZER:mailto:bo@example.com\\r\\nATTENDEE:mailto:ana@example.org\\r\\nEND:VEVENT\\r\\nEND:VCALENDAR\\r\\n'));await c.write(Calendar.withInvitation(had,inv,'yes',{sender:'bo@example.com',me:{mail:'ana@example.org',name:'Ana Prado'}}).bytes)})()`); w.check('another invitation is in the calendar', (await words(a)).includes('Choir'));
  await a.click(button('Yes')); await w.until('a yes puts it into the calendar of Drive', async () => (await words(a)).includes('Plan the garden'), 15000); await a.shot('mail-invited');
  w.check('and the other one is still there', (await words(a)).includes('Choir'));
  // The calendar as a tab over the same file. The invitation is for five days from now, so it can lie in the week after the one that shows first.
  await w.until('the way to it is there', () => a.js(`!!${button('Show in calendar')}`)); await a.click(button('Show in calendar')); await w.until('the tab shows it', () => a.js(`[...document.querySelectorAll('.almail-viewer .program')].some((e)=>e.innerText.includes('Plan the garden'))`), 10000); await sleep(400); await a.shot('mail-calendar');
  await a.js(`document.querySelector('.almail-viewer .program').querySelector('[tabindex]')?.focus()`); await a.key('c'); await sleep(400); await a.type('Dentist tomorrow 15:00'); await sleep(200); await a.key('Enter'); await sleep(300); await a.key('Escape');
  await w.until('what is written there is saved', async () => (await words(a)).includes('Dentist'), 15000); w.check('and Mail is still open', await a.js(`!!Mail.drive.shown`));
  await a.click(button('Mail', '.almail-tabs')); await sleep(400);
  // A name out of Contacts
  await a.js(`void ${app}.write()`); await sleep(500); const found = await a.js(`(async()=>[...(await ${app}.contacts())?.emails('quen',{limit:8})??[]].map((c)=>c.address))()`); w.check('it knows the people in Contacts', found.includes('quentin@example.net'), found);
  await a.type('quen'); await w.until('and suggests them', () => see(a, 'quentin@example.net')); await a.shot('mail-names'); await a.js(`void ${app}.writer.close()`);
  // Back in Drive
  await a.js(`void Mail.drive.hide()`); await w.until('it closes', () => a.js(`!Mail.drive.shown`)); await a.safe(); await a.shot('mail-after');
  await a.program('calendar'); const planned = () => a.js(`(document.querySelector('dialog.viewer .program')?.innerText||'').includes('Plan the garden')`);
  await w.until('the calendar is open', () => a.js(`!!document.querySelector('dialog.viewer .alcal-turns [aria-label=After]')`)); await sleep(800); if (!(await planned())) await a.click('dialog.viewer .alcal-turns [aria-label=After]'); await w.until('the calendar of the side bar is the same', planned); 
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('another computer has all of it', async () => { const l = await words(b); return l.includes('Dentist') && l.includes('Plan the garden'); }, 30000);
  // Mail in two windows of one browser, and on another computer. All of them write into the same files at once.
  await a.key('Escape'); await a.click('.viewbar [aria-label=Close]'); await w.until('the calendar closes', () => a.js(`!$('dialog.viewer')`));
  const c = await A.window(); await c.ready(); for (const t of [a, c, b]) await t.js('void Mail.drive.show()');
  await w.until('Mail is open in three windows', async () => (await Promise.all([a, c, b].map((t) => t.js(`!!Mail.drive.shown&&${app}.box.ready&&${app}.box.mails.size>=46`)))).every(Boolean), 30000);
  const me = await Promise.all([a, c, b].map((t) => t.js(`${app}.box.me`))); w.check('two windows count as one computer, and another browser as another', me[0] === me[1] && me[0] !== me[2], me);
  w.check('and one of the two windows talks to the provider', (await Promise.all([a, c].map((t) => t.js(`!!${app}.sync`)))).filter(Boolean).length === 1);
  await Promise.all([a, c, b].map((t, i) => t.js(`(async()=>{const b=${app}.box;for(let n=0;n<12;n++){b.set('x:${i}-'+n,1);b.keep('accounts','s:x${i}-'+n,1);const l=b.look();await b.save(true);await l;await new Promise((r)=>setTimeout(r,60))}})()`)));
  const all36 = (t) => t.js(`(()=>{const b=${app}.box;let n=0;for(let i=0;i<3;i++)for(let k=0;k<12;k++)n+=(b.get('x:'+i+'-'+k)===1)+(b.setting('x'+i+'-'+k)===1);return n})()`);
  for (const [t, n] of [[a, 'the first window'], [c, 'the second'], [b, 'the other computer']]) await w.until(`${n} has what all of them stored`, async () => (await all36(t)) === 72, 30000);
  await w.until('and all mails with their places', async () => (await Promise.all([a, c, b].map((t) => t.js(`[...${app}.box.mails.values()].filter((m)=>m.at.length).length`)))).every((n) => n >= 46 && n === [...new Set(p.folder('[Gmail]/All Mail').mails)].length), 15000);
  const kept = (t) => t.js(`[...S.files.values()].filter((f)=>f.type==='mail'&&cur(f)&&!cur(f).gone).map((f)=>cur(f).name.replace(/^New .*/,'New')).sort().join()`);
  // The first window had no number yet when it began, and wrote into a file under a name of its own.
  for (const t of [a, c, b]) await w.until('each file is there once', async () => /^Accounts.almail,Changes.almail,(Drafts.almail,)?New(,New)?(,State.almail)?$/.test(await kept(t)));
  w.check('there is one calendar', await b.js(`[...S.files.values()].filter((f)=>f.type==='calendar'&&!cur(f).gone).length`) === 1, await b.names());
  p.stop();
});
