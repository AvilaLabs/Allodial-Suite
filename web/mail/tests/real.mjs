// Mail in the real Drive with the real local program, a real host and two browsers. Needs a build of Drive that may reach this computer:
//   cargo build -p allodial-drive --features tried
import { live, sleep } from '../../tests/live.mjs';
import { Provider } from './provider.mjs';
import { fill, mail } from './sample.mjs';
await live('real', 7970, async (w) => {
  const p = await new Provider('gmail').start(7971, 7972);
  fill(p);
  const A = await w.browser(), a = await A.window(), app = 'Mail.drive.shown.open.app', ACCOUNT = { mail: 'ana@example.org', name: 'Ana Prado', user: 'ana@example.org', pass: 'abcd efgh ijkl mnop', imap: { host: 'localhost', port: 7971 }, smtp: { host: 'localhost', port: 7972 }, added: 1 };
  const size = (t) => t.js(`${app}.box.mails.size`), open = async (t) => { await t.ready(); await t.js(`void Mail.drive.show()`); await w.until('Mail is open', () => t.js(`!!Mail.drive.shown&&${app}.box.ready`)); };
  await open(a); await a.shot('drive-first');
  await a.js(`${app}.box.keep('accounts','a:a1',${JSON.stringify(ACCOUNT)})`);
  await w.until('all mail came through the local program', async () => await size(a) === 46, 30000);
  await w.until('and is stored', () => a.js(`!${app}.unsaved&&!${app}.sync.accounts.get('a1').filling`), 30000);
  w.say = (s) => console.log(s);
  w.say(await a.js(`[...S.files.values()].filter(f=>!cur(f).gone).map(f=>cur(f).name+' '+cur(f).size+' '+f.v.length).join('\\n')`));
  await a.shot('drive-mail');
  // Another browser, which is another computer
  const B = await w.browser(), b = await B.window();
  await open(b);
  await w.until('another computer has it too, with the login', () => b.js(`${app}.box.mails.size===46&&${app}.box.accounts.length===1`), 30000);
  await a.js(`(()=>{const x=${app},m=[...x.box.mails.values()].find(m=>m.about.s==='Quince jam');x.act([m],{star:1})})()`);
  await w.until('what one does is on the other', () => b.js(`[...${app}.box.mails.values()].find(m=>m.about.s==='Quince jam').star`), 30000);
  await a.js(`void ${app}.write()`); await a.js(`(()=>{const x=${app}.writer;x.subject.value='From A';x.text.textContent='Not finished';x.changed()})()`);
  await w.until('a draft goes along', () => b.js(`${app}.box.all('drafts','d:').some(d=>d.subject==='From A'&&d.html.includes('Not finished'))`), 30000);
  // The same draft on two computers at the same time
  await b.js(`(()=>{const x=${app},d=x.box.all('drafts','d:').find(d=>d.subject==='From A');void x.write(d.id,d)})()`); await w.until('it opens there', () => b.js(`${app}.writer?.subject.value==='From A'`));
  await Promise.all([a.js(`(()=>{const x=${app}.writer;x.text.textContent='Written on A';x.changed()})()`), b.js(`(()=>{const x=${app}.writer;x.text.textContent='Written on B';x.changed()})()`)]);
  // On a busy computer it takes longer than the four seconds between two looks.
  await w.until('both versions get there', () => a.js(`['Written on A','Written on B'].every(s=>${app}.box.all('drafts','d:').some(d=>(d.html||d.text).includes(s)))`), 30000);
  for (const [n, t] of [['A', a], ['B', b]]) w.check(`${n} still has its own words in front of it`, await t.js(`${app}.writer.text.textContent`) === `Written on ${n}`, await t.js(`${app}.writer.text.textContent`));
  const drafts = await a.js(`${app}.box.all('drafts','d:').map(d=>d.html||d.text)`); w.check('and neither is lost', ['Written on A', 'Written on B'].every((s) => drafts.some((d) => d.includes(s))), drafts);
  p.put(mail({ subject: 'For both' }));
  await w.until('new mail is on both', async () => await size(a) === 47 && await size(b) === 47, 30000);
  // Files to Drive and out of it
  await a.js(`${app}.shelf.keep('Recipe.txt',new TextEncoder().encode('Quinces'))`);
  await w.until('a file is kept in Drive', () => b.js(`[...S.files.values()].some(f=>cur(f).name==='Recipe.txt')`), 30000);
  w.check('and can go into a mail', await a.js(`(async()=>{const x=${app},f=x.shelf.files().find(f=>f.name==='Recipe.txt');return new TextDecoder().decode(await x.box.store.fetch(f.id))})()`) === 'Quinces');
  await a.js(`void ${app}.writer.close()`); await b.js(`void ${app}.writer.close()`);
  // A second window of the same browser follows through the files, and only one of them talks to the provider
  const a2 = await A.window(); await open(a2); await w.until('a second window has it all', async () => await size(a2) === 47, 15000);
  await a2.js(`(()=>{const x=${app},m=[...x.box.mails.values()].find(m=>m.about.s==='Bike parts 5');x.act([m],{to:'archive'})})()`);
  await w.until('what the second window does reaches the provider', () => !p.folder('[Gmail]/All Mail').mails.find((m) => m.raw.includes('Subject: Bike parts 5\r\n')).labels.has('\\Inbox'), 20000);
  w.check('through one window', await a2.js(`!${app}.sync?.accounts.get('a1')?.up`));
  // The host knows nothing
  await a.js(`void Mail.drive.hide()`); await w.until('it closes', () => a.js(`!Mail.drive.shown`)); await a.shot('drive-after');
  await a.load(); await open(a); await w.until('and opens again with everything', async () => await size(a) === 47, 30000);
  await a.js(`Mail.drive.hide()`); await sleep(500); await b.js(`Mail.drive.hide()`); await sleep(1500);
  w.say(await a.js(`[...S.files.values()].map(f=>cur(f).name+' '+cur(f).size+' '+f.v.length+' '+cur(f).gone).join('\\n')`));
  p.stop();
});
