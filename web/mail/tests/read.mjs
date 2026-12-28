// More of what one does with Mail: single mails, finding what is in the bin, printing, several accounts, and a phone.
import { live, sleep, CTRL } from './live.mjs';
import { fill, mail } from './sample.mjs';
live('read', 7950, async (w) => {
  const p = await w.provider('gmail'), q = await w.provider('dovecot', {}, 10), t = await w.window(), app = 'Mail.now.app', paper = `document.querySelector('.almail-paper')`;
  fill(p); q.put(mail({ subject: 'At the other place', to: 'ana@work.example', from: 'Library <desk@example.net>' }));
  await t.account(); await w.until('all mail is there', () => t.js(`${app}.box.mails.size===46&&!${app}.sync.accounts.get('a1').filling`), 20000);
  const n = (await t.js(`${app}.items.length`));
  // What is in the bin is found too, if one wants
  await t.click(t.row('Quince jam')); await t.key('#'); await w.until('in the bin', async () => !(await t.list()).includes('Quince jam'));
  await t.key('/'); await t.type('jam'); await w.until('it says that there is more', () => t.see('1 more in the bin or junk', '.almail-bar')); await t.shot('elsewhere');
  await t.click(t.button('1 more in the bin or junk')); await w.until('and shows it', async () => (await t.list()).includes('Quince jam')); await sleep(100); await t.click(t.row('Quince jam')); await sleep(300); await t.shot('any'); await w.until('it opens', () => t.see('Quince jam', '.almail-pane h2'));
  await t.key('z'); await t.key('Escape'); await t.key('Escape'); await t.key('g'); await t.key('i'); await w.until('and is back', async () => (await t.list()).includes('Quince jam'));
  // Every mail on its own
  await t.click(t.button('Settings', '.almail-side')); await sleep(200); await t.click('.almail-later.on input'); await t.shot('apart'); await t.click(t.button('Done', 'dialog'));
  await w.until('each mail has its own row', async () => (await t.js(`${app}.items.length`)) === n + 1 && (await t.list()).includes('Re: Garden on Saturday'), 3000);
  await t.click(t.row('Re: Garden on Saturday')); await w.until('and opens alone', () => t.js(`document.querySelectorAll('.almail-pane .almail-mail').length===1`));
  await t.key('r'); await w.until('an answer still belongs to it', () => t.js(`(${app}.writer?.d.answers||'').includes('garden-2')`)); await t.js(`void ${app}.writer.close()`);
  await t.js(`${app}.box.keep('accounts','s:apart',0)`); await w.until('and together again', async () => (await t.js(`${app}.items.length`)) === n);
  // Printing
  await t.click(t.row('Quince jam')); await t.key('p', CTRL); await w.until('a mail is on the paper', () => t.js(`(()=>{const d=${paper}?.contentDocument,s=d?.querySelector('section')?.shadowRoot;return s?.textContent.includes('second jar')&&s.querySelector('img').naturalWidth>0&&d.body.textContent.includes('Mei Sato <mei@example.net>')&&d.body.textContent.includes('Recipe.txt')})()`));
  await t.js(`${paper}.style.cssText='left:0;z-index:99;background:#fff'`); await t.shot('paper'); await t.js(`${paper}.gone()`);
  await t.key('u'); await t.click(`(${t.row('Bike parts 5')}.querySelector('.almail-tick'))`); await t.click(`(${t.row('Garden on Saturday')}.querySelector('.almail-tick'))`); await t.key('p', CTRL);
  await w.until('several are printed together', () => t.js(`${paper}?.contentDocument.querySelectorAll('article').length===3`)); await t.js(`${paper}.gone()`); await t.key('Escape');
  // Names from the contacts, which are read again only after a change
  await t.js(`(()=>{let n=0;globalThis.reads=()=>n;globalThis.Contacts={lookup:(b)=>({emails:(q)=>'zoe'.startsWith(q)?[{id:'1',name:b,address:'zoe@example.net'}]:[]})};${app}.shelf.contacts={version:()=>globalThis.bookVersion??1,read:async()=>{n++;return ['Zoe '+n]}}})()`);
  w.check('contacts are suggested', await t.js(`(async()=>{const a=await ${app}.suggest('zo'),b=await ${app}.suggest('z');globalThis.bookVersion=2;const c=await ${app}.suggest('zoe');return [a[0],b[0][1],c[0][1],reads()].join()})()`) === 'zoe@example.net,Zoe 1,Zoe 1,Zoe 2,2');
  // Two accounts and one inbox
  await t.js(`${app}.box.keep('accounts','a:a2',{mail:'ana@work.example',name:'Ana Prado',user:'ana@example.org',pass:'abcd efgh ijkl mnop',imap:{host:'localhost',port:993},smtp:{host:'localhost',port:465},added:2})`).catch(() => {});
  w.say(await t.js(`JSON.stringify(${app}.box.accounts.map(a=>a.mail))`));
  await w.until('the second one has its mail', () => t.js(`[...${app}.box.mails.values()].some(m=>m.acct==='a2')`), 15000);
  w.check('one inbox has both', await t.js(`new Set(${app}.items.flatMap(x=>${app}.mailsOf(x).map(m=>m.acct))).size`) === 2); await t.shot('two');
  // A phone
  await t.size(390, 844, true); await t.key('g'); await t.key('i'); await sleep(200); await t.shot('phone-list');
  w.check('nothing is wider than the phone', await t.js(`document.documentElement.scrollWidth`) <= 390); await t.click(t.row('Garden on Saturday')); await w.until('the mail has the whole width', () => t.js(`document.querySelector('.almail-pane').getBoundingClientRect().width===390`)); await sleep(200); await t.shot('phone-mail');
  await t.click(t.button('Back to the list', '.almail-pane')).catch(async (e) => w.check('there is a way back', false, e.message)); await w.until('back', () => t.js(`${app}.open===null`));
  const small = await t.js(`[...document.querySelectorAll('.almail button')].filter(b=>b.getClientRects().length&&!b.disabled).map(b=>[b.getAttribute('aria-label')||b.textContent.trim(),Math.round(b.getBoundingClientRect().height)]).filter(([n,h])=>h<30)`); w.check('what one presses is large enough', !small.length, small);
  w.check('every button has a name', await t.js(`![...document.querySelectorAll('button')].some(b=>!b.textContent.trim()&&!b.getAttribute('aria-label'))`));
});
