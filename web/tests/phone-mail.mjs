// Mail as the app for phones shows it, under the address it has there. So what Mail sends goes in a header, through `phone/send.js` to the
// door, and on to a real Drive, which connects to the small provider of Mail's own tests. Needs a build of Drive that may reach this computer,
// with the feature `tried`.
import { live, sleep } from './live.mjs';
import { appDoor } from './app-door.mjs';
import { Provider } from '../mail/tests/provider.mjs';
import { fill, mail } from '../mail/tests/sample.mjs';
await live('phone-mail', 7447, async (w) => {
  const p = await new Provider('gmail').start(w.port + 1, w.port + 2); fill(p);
  const app = 'Mail.drive.shown.open.app', ACCOUNT = { mail: 'ana@example.org', name: 'Ana Prado', user: 'ana@example.org', pass: 'abcd efgh ijkl mnop', imap: { host: 'localhost', port: w.port + 1, how: 'tls' }, smtp: { host: 'localhost', port: w.port + 2, how: 'tls' } };
  const heard = [];
  let door = null;
  try {
    door = await appDoor(w.port, (path) => heard.push(path));
    const B = await w.browser(null, [`--host-resolver-rules=MAP allodial.invalid 127.0.0.1:${door.address().port}`, '--unsafely-treat-insecure-origin-as-secure=http://allodial.invalid']);
    const a = await B.window('http://allodial.invalid/'); await a.c('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
    await w.until('it asks for a key', () => a.js(`!!$('dialog.start')`)); // the app speaks once the page is there
    await a.js(`(()=>{const c=new MessageChannel();c.port2.onmessage=(e)=>{const m=JSON.parse(e.data);if(m.what==='both')c.port2.postMessage(JSON.stringify({n:m.n,there:false,can:true,kept:false,choice:0}))};dispatchEvent(new MessageEvent('message',{data:'allodial',ports:[c.port1]}));c.port2.postMessage(JSON.stringify({what:'hello',can:true,lock:false,signs:{}}))})()`);
    await a.ready();
    await a.program('mail'); await w.until('Mail opens', () => a.js(`!!Mail.drive.shown&&${app}.box.ready`));
    await a.js(`${app}.box.keep('accounts','a:a1',${JSON.stringify(ACCOUNT)})`);
    await w.until('all 46 mails come', () => a.js(`${app}.box.mails.size===46&&!${app}.sync.accounts.get('a1').filling`), 30000 * (process.env.PATIENCE || 1));
    w.check('and they came through the door of the app', heard.includes('/mail'), [...new Set(heard)]);
    await sleep(400); await a.shot('phone-mail-list');

    // A mail is opened, with its text and its picture on the screen.
    await a.click(`([...document.querySelectorAll('.almail-item')].find((e)=>e.innerText.includes('Quince jam')))`);
    await w.until('a mail opens and its text is on the screen', () => a.js(`(()=>{const f=document.querySelector('.almail-pane iframe');if(!f||!f.contentDocument?.body.innerText.includes('second jar'))return false;const r=f.getBoundingClientRect();return r.width>0&&r.height>0&&r.left<innerWidth&&r.right>0&&f.contentDocument.querySelector('img')?.naturalWidth>0})()`));
    await a.shot('phone-mail-open');

    p.put(mail({ subject: 'Just now', text: 'This one was put in later.' }));
    await w.until('a mail that comes later comes by itself', () => a.js(`[...${app}.box.mails.values()].some((m)=>m.about.s==='Just now')`));

    // Sending, with the time for taking it back made short.
    const post = (subject, files) => a.js(`void (${app}.box.keep('accounts','s:undo',1),${app}.post({acct:'a1',to:[['bo@example.com']],subject:${JSON.stringify(subject)},text:'Hello',html:'<div>Hello</div>',files:${files}},'Sending'))`);
    await post('From the phone', '[]');
    await w.until('a mail is sent', () => p.sent.length === 1 && /^Subject: From the phone\r$/m.test(p.sent[0].raw));

    // An attachment out of Drive. It is larger than one piece, so it goes through many headers.
    const size = 3000000;
    await a.add([['Big.bin', size]]); await a.safe(60000);
    const before = heard.filter((x) => x === '/mail').length;
    await post('With a file', `[...S.files.values()].filter((f)=>cur(f).name==='Big.bin').map((f)=>({name:'Big.bin',kind:'application/octet-stream',size:${size},drive:f.id}))`);
    await w.until('a mail with a file of 3 MB is sent', () => p.sent.length === 2, 60000 * (process.env.PATIENCE || 1));
    const part = (p.sent[1]?.raw ?? '').split(/\r\n--/).find((s) => s.split('\r\n\r\n')[0].includes('Big.bin')) ?? '';
    const got = Buffer.from(part.slice(part.indexOf('\r\n\r\n') + 4), 'base64'), sent = Buffer.from(new Uint8Array(size).map((_, i) => i * 7 + (i >> 8)));
    w.check('and the file arrives whole', got.equals(sent), [got.length, size]);
    w.check('in pieces', heard.filter((x) => x === '/mail').length - before > 10, heard.filter((x) => x === '/mail').length - before);
    // Nothing is left on its way, so nothing is sent a second time.
    await w.until('both are done with', () => a.js(`!${app}.box.all('drafts','o:').length`));
    w.check('and each went out once', p.sent.length === 2, p.sent.length);
    await a.shot('phone-mail-after');
  } finally { p.stop(); door?.close(); door?.closeAllConnections(); }
}); // an error on the page counts as a failed check
