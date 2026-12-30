// Using Mail with real keys and the mouse: the list, undo, search, writing, sending, drafts, files, the calendar and being offline.
import { live, sleep, CTRL, SHIFT } from './live.mjs';
import { fill, mail, PNG } from './sample.mjs';
live('use', 7830, async (w) => {
  const p = await w.provider('gmail'), t = await w.window(), all = p.folder('[Gmail]/All Mail'), app = 'Mail.now.app', has = (s, l) => all.mails.find((m) => m.raw.includes(`Subject: ${s}\r\n`))?.labels.has(l), flag = (s, f) => all.mails.find((m) => m.raw.includes(`Subject: ${s}\r\n`))?.flags.has(f);
  fill(p);
  await t.account(); await t.js(`${app}.box.keep('accounts','s:undo',2)`);
  await w.until('all mail is there', () => t.js(`${app}.box.mails.size===46&&!${app}.sync.accounts.get('a1').filling`), 20000);
  const unread = () => t.js(`document.querySelector('[data-place=inbox] b')?.textContent||'0'`), toast = (s) => w.until(`says ${s}`, () => t.see(s, '.almail-toasts')), menu = (s) => t.click(`([...document.querySelectorAll('.almail-popup button')].find(e=>e.firstChild.textContent===${JSON.stringify(s)}))`);
  // The list
  await w.until('unread are counted', async () => (await unread()) === '3', 3000);
  await t.click(t.row('Quince jam')); await t.key('e'); await toast('archived');
  w.check('archived, and the next one opens', !(await t.list()).includes('Quince jam') && await t.see('Your order', '.almail-pane h2'));
  await w.until('the provider knows', () => !has('Quince jam', '\\Inbox'));
  await t.key('z'); await w.until('undone', async () => (await t.list()).includes('Quince jam')); await w.until('there too', () => has('Quince jam', '\\Inbox'));
  await t.key('Z', SHIFT); await w.until('done again', async () => !(await t.list()).includes('Quince jam')); await t.key('z', CTRL); await w.until('undone again', async () => (await t.list()).includes('Quince jam'));
  await t.key('u'); w.check('back to the list', await t.js(`document.activeElement.className==='almail-list'&&!${app}.open`));
  await t.click(`(${t.row('Photos from Sunday 1')}.querySelector('.almail-tick'))`); await t.click(t.row('Library') === '' ? '' : t.row('A book is due 3'), { modifiers: SHIFT });
  w.check('three are picked', await t.see('3 picked', '.almail-bar')); await t.shot('picked');
  await t.key('#'); await toast('3 conversations moved to the bin'); await w.until('gone from the list', async () => !(await t.list()).includes('A book is due 3'));
  await t.click(t.button('Undo', '.almail-toasts')); await w.until('all three are back', async () => (await t.list()).filter((s) => /Sunday 1$|shed 2$|due 3$/.test(s)).length === 3);
  await t.key('Escape'); await t.click(`(${t.row('Bike parts 5')}.querySelector('.almail-star'))`); await w.until('the star is at the provider', () => flag('Bike parts 5', '\\Flagged'));
  await t.key('g'); await t.key('s'); await w.until('starred', async () => (await t.list()).join() === 'Bike parts 5'); await t.key('g'); await t.key('i');
  await t.key('j'); await t.key('j'); await t.key('Enter'); w.check('keys open one', await t.js(`!!${app}.open`)); await t.key('u');
  // Labels
  await t.click(t.row('Rent for the shed 2')); await t.key('l'); await t.type('House'); await t.key('Enter'); await w.until('a label is made and given', () => has('Rent for the shed 2', 'House'), 8000);
  await w.until('it is a place', () => t.see('House', '.almail-side')); await t.shot('label');
  await t.key('v'); await t.type('hou'); await t.key('Enter'); await w.until('moved there', () => !has('Rent for the shed 2', '\\Inbox') && has('Rent for the shed 2', 'House')); await t.key('u');
  // Search
  await t.key('/'); await t.type('iris spade'); await w.until('found', async () => (await t.list()).join() === 'Garden on Saturday'); await t.shot('search');
  await t.key('a', CTRL); await t.type('from:mei quince'); await w.until('by sender', async () => (await t.list()).length > 2 && (await t.list()).every((s) => /uince/.test(s)), 3000); await t.key('Escape'); await t.key('Escape');
  await w.until('and back', async () => (await t.list()).length > 10);
  // Writing
  await t.key('c'); await t.type('iris'); await w.until('names are suggested', () => t.see('iris@example.net', '.almail-suggest')); await t.shot('suggest'); await t.key('Enter'); await t.type('new.person@example.com,');
  w.check('two people', await t.js(`document.querySelectorAll('.almail-piece').length`) === 2); await t.key('Tab'); await t.key('Tab'); await t.key('Tab'); await t.js(`document.querySelector('.almail-writer input[aria-label=Subject]').focus()`); await t.type('Spade, please'); await t.key('Tab');
  w.check('the text has the cursor', await t.js(`document.activeElement.className==='almail-text'`)); await t.type('Dear Iris,\n'); await t.click(t.button('Bold', '.almail-writer')); await t.type('thank you'); await t.click(t.button('Bold', '.almail-writer')); await t.type(' for the spade. It is attached.');
  await sleep(900); w.check('a draft is kept while typing', await t.js(`${app}.box.all('drafts','d:').length===1&&${app}.box.all('drafts','d:')[0].html.includes('<b>thank you</b>')`), await t.js(`JSON.stringify(${app}.box.all('drafts','d:'))`));
  await t.shot('write'); await t.key('Escape'); await w.until('the window is closed', () => t.js(`!document.querySelector('.almail-writer')`)); await t.key('g'); await t.key('d'); w.check('it is in Drafts', (await t.list()).join() === 'Spade, please'); await t.shot('drafts');
  await t.click(t.row('Spade')); w.check('it opens as it was', await t.js(`document.querySelector('.almail-text').innerHTML.includes('thank you')&&document.querySelectorAll('.almail-piece').length===2`));
  await t.click(t.button('Send', '.almail-writer')); w.check('it asks about the missing file', await t.see('Send it without a file?', 'dialog')); await t.click(t.button('Go back', 'dialog'));
  await t.js(`(async()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob('${PNG}'),c=>c.charCodeAt(0))],'spade.png',{type:'image/png'}));document.querySelector('.almail-writer').dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}))})()`);
  await w.until('a file is dropped', () => t.see('spade.png', '.almail-writer')); await w.until('and stored', () => t.js(`${app}.writer.d.files[0].part!=null`));
  await t.key('Enter', CTRL); await toast('Sending'); await t.click(t.button('Undo', '.almail-toasts')); await w.until('taken back', () => t.js(`!!${app}.writer`)); await sleep(2500); w.check('nothing went out', p.sent.length === 0);
  await t.click(t.button('Send', '.almail-writer')); await w.until('sent', () => p.sent.length === 1, 9000); const s = p.sent[0], raw = String(s.raw ?? s.data ?? s);
  w.check('as it was meant', /To: .*iris@example.net/.test(raw) && raw.includes('spade.png') && /<b>thank you<\/b>/.test(raw) && !/X-Mailer|User-Agent|allodial/i.test(raw), raw.slice(0, 900)); w.say(raw.split('\r\n\r\n')[0].replace(/\r\n/g, ' | '));
  await w.until('nothing is left on the way', () => t.js(`${app}.box.all('drafts','').length===0`)); await t.key('g'); await t.key('t'); await w.until('it is in Sent', async () => (await t.list())[0] === 'Spade, please', 9000); await t.shot('sent');
  // Answering
  await t.key('g'); await t.key('i'); await t.click(t.row('Garden on Saturday')); await t.click(t.button('Reply to all', '.almail-reply')); await w.until('both get it', () => t.js(`${app}.writer?.to.list.length===1&&${app}.writer.cc.list.length===1`)); await t.type('At nine then.'); await t.click(t.button('Send', '.almail-writer')); await w.until('answered', () => p.sent.length === 2, 9000);
  const a = String(p.sent[1].raw ?? p.sent[1].data); w.check('it belongs to the conversation', /In-Reply-To: <garden-2@example.net>/.test(a) && /References: <garden-1@example.com>\s+<garden-2@example.net>/.test(a) && /^> I can bring the good spade/m.test(a.replace(/=\r\n/g, '').replace(/=20/g, ' ')), a.slice(0, 1500)); await w.until('marked as answered', () => flag('Re: Garden on Saturday', '\\Answered'));
  // Passing on, with files
  await t.click(t.row('Quince jam')); await w.until('open', () => t.see('Recipe.txt', '.almail-pane')); await t.key('f'); await w.until('files come along', () => t.js(`${app}.writer?.d.files.length===3&&${app}.writer.d.files.every(f=>!f.busy)`)); await t.type('tomas@example.net,'); await t.shot('forward'); await t.key('Enter', CTRL); await w.until('passed on', () => p.sent.length === 3, 9000);
  const f = String(p.sent[2].raw ?? p.sent[2].data); w.check('with the picture and the files', f.includes('Recipe.txt') && f.includes('plan.pdf') && /Content-ID: <jam@example.net>/i.test(f) && /src=3D"cid:jam@example.net"|src="cid:jam@example.net"/.test(f), f.slice(0, 600));
  // Invitation and calendar
  await t.click(t.row('Plan the garden')); await w.until('an invitation', () => t.see('Kitchen table', '.almail-pane')); w.check('nothing is in the calendar yet', await t.js(`(async()=>{const c=await ${app}.shelf.calendar.read();return !c||!new TextDecoder().decode(c).includes('garden')})()`));
  await t.click(t.button('Yes', '.almail-date')); await w.until('answered', () => p.sent.length === 4, 9000); w.check('as a calendar reply', /method=REPLY/i.test(String(p.sent[3].raw ?? p.sent[3].data))); await w.until('the button stays on', () => t.js(`[...document.querySelectorAll('.almail-date button')].find(b=>b.textContent==='Yes')?.getAttribute('aria-pressed')==='true'`)); await t.shot('yes');
  await t.key('g'); await t.key('c'); await w.until('the calendar is a tab', () => t.js(`!!document.querySelector('.almail-cal').firstElementChild&&!document.querySelector('.almail-cal').hidden`)); await sleep(500); await t.shot('calendar'); await t.click(t.button('Mail', '.almail-tabs')); await w.until('and back', () => t.js(`document.querySelector('.almail-cal').hidden`));
  // Offline
  w.way.off = true; w.way.cut(); await w.until('it says so', () => t.see('tries again', '.almail-side'), 9000); await t.shot('offline'); await t.click(t.row('Bike parts 5')); await t.key('e'); await w.until('it works offline', async () => !(await t.list()).includes('Bike parts 5')); w.way.off = false; await t.js(`${app}.sync.now()`); await w.until('and is done later', () => !has('Bike parts 5', '\\Inbox'), 15000);
  // New mail while it is open
  p.put(mail({ subject: 'Just now', from: 'Jon Holm <jon@example.net>' })); await w.until('new mail comes by itself', async () => (await t.list())[0] === 'Just now', 15000);
  await t.click(t.button('Settings', '.almail-side')); await sleep(250); await t.shot('settings'); w.check('later things are grayed', await t.js(`document.querySelector('.almail-later:not(.on) input').disabled`)); await t.click(t.button('Done', 'dialog')); await t.key('?'); await sleep(250); await t.shot('keys'); await t.key('Escape');
  await t.key('c'); await t.js(`document.querySelector('.almail-writer input[aria-label=To]').focus()`); await t.type('jon@example.net,'); await t.click(t.button('Send later', '.almail-writer')); await sleep(200); await t.shot('later'); await menu('Tomorrow morning'); await t.click(t.button('Send', 'dialog')); await w.until('it waits', () => t.see('On the way', '.almail-side')); await t.click(t.button('On the way1', '.almail-side')); await t.shot('waiting');
});
