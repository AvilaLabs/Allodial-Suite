// Mails that want to do harm, in a real browser: nothing in them runs, nothing loads, nothing gets out of its frame.
import { live, sleep, CTRL } from './live.mjs';
import { mail, PNG } from './sample.mjs';
live('hostile', 7870, async (w) => {
  const p = await w.provider('dovecot'), t = await w.window(), app = 'Mail.now.app', asked = [];
  const EVIL = [
    '<script>top.hacked=1</script><img src=x onerror="top.hacked=2"><svg onload="top.hacked=3"><script>top.hacked=4</script></svg>',
    '<iframe srcdoc="<script>top.hacked=5</script>"></iframe><object data="http://127.0.0.1:7870/seen?object"></object><embed src="http://127.0.0.1:7870/seen?embed">',
    '<a href="javascript:top.hacked=6">press</a><a href="data:text/html,<script>top.hacked=7</script>">press</a><a href=" java\tscript:top.hacked=8">press</a>',
    '<link rel="stylesheet" href="http://127.0.0.1:7870/seen?link"><style>@import "http://127.0.0.1:7870/seen?import";body{background:url(http://127.0.0.1:7870/seen?css)}@font-face{font-family:x;src:url(http://127.0.0.1:7870/seen?font)}p{font-family:x;background-image:image-set("http://127.0.0.1:7870/seen?set" 1x)}</style><p>text</p>',
    '<img src="http://127.0.0.1:7870/seen?img"><img srcset="http://127.0.0.1:7870/seen?srcset 1x"><picture><source srcset="http://127.0.0.1:7870/seen?source"><img src="//127.0.0.1:7870/seen?bare"></picture><video poster="http://127.0.0.1:7870/seen?poster" src="http://127.0.0.1:7870/seen?video"></video><audio src="http://127.0.0.1:7870/seen?audio"></audio><input type="image" src="http://127.0.0.1:7870/seen?input"><table background="http://127.0.0.1:7870/seen?table"><tr><td>x</td></tr></table>',
    '<meta http-equiv="refresh" content="0;url=http://127.0.0.1:7870/seen?refresh"><base href="http://127.0.0.1:7870/seen?base"><form action="http://127.0.0.1:7870/seen?form"><input autofocus onfocus="top.hacked=9"><button>go</button></form><div style="position:fixed;inset:0;z-index:9999;background:red">over everything</div>',
    '</style></body></html><script>parent.hacked=10</script><math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=top.hacked=11&gt;">',
    '<noscript><p title="</noscript><img src=x onerror=top.hacked=12>"></noscript><template><img src=x onerror=top.hacked=13></template><a href="http://127.0.0.1:7870/seen?ping" ping="http://127.0.0.1:7870/seen?ping" target="_top" id="Mail" name="Mail">x</a>',
    `<div>${'<div>'.repeat(3000)}deep${'</div>'.repeat(3000)}</div>`, `<p>${'wide'.repeat(3000)}</p><table width="4000"><tr><td>4000</td></tr></table>`,
  ];
  EVIL.forEach((html, i) => p.put(mail({ subject: `Evil ${i}`, html, text: 'x', from: `"<img src=x onerror=top.hacked=20>" <e${i}@evil.example>`, files: i === 1 ? [{ name: '<img src=x onerror=top.hacked=21>.html', kind: 'text/html', bytes: '<script>top.hacked=22</script>' }, { name: 'drawing.svg', kind: 'image/svg+xml', bytes: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>top.hacked=23</script><image href="http://127.0.0.1:7870/seen?svg"/></svg>' }, { name: 'photo\u202Egnp.exe', kind: 'image/png', bytes: Buffer.from(PNG, 'base64') }] : [] })));
  p.put(mail({ subject: '<img src=x onerror=top.hacked=30>', text: '<script>top.hacked=31</script>' }));
  p.put('Subject: \xff\xfe\r\nFrom: \r\nContent-Type: multipart/mixed; boundary="a"\r\n\r\n--a\r\nContent-Type: multipart/mixed; boundary="a"\r\n\r\n--a\r\n\r\n');
  p.put('garbage without a head at all');
  await t.c('Network.enable').catch(() => {});
  await t.account(); await w.until('all are there', () => t.js(`${app}.box.mails.size===${EVIL.length + 3}`), 20000);
  await sleep(300);
  const n = (await t.js(`${app}.items.length`));
  for (let i = 0; i < n; i++) {
    await t.js(`void ${app}.enter(${app}.items[${i}])`);
    await w.until(`mail ${i} is shown`, () => t.js(`(()=>{const b=document.querySelector('.almail-pane .almail-body');return b&&!b.querySelector('.almail-wait')})()`), 16000);
    await sleep(120);
    if (i === 3 || i === 6) await t.shot(`evil${i}`);
  }
  await sleep(800);
  w.check('nothing ran', await t.js(`typeof top.hacked==='undefined'`), await t.js(`top.hacked`));
  w.check('nothing was asked for', w.asked.filter((u) => u.includes('seen')).length === 0, w.asked.filter((u) => u.includes('seen')));
  w.check('the page is where it was', await t.js(`location.pathname==='/mail/'&&typeof Mail==='object'`));
  await t.click(t.row('Evil 1')); await w.until('its files are shown by name', () => t.see('.html', '.almail-files')); await t.click(`(document.querySelector('.almail-file'))`); await sleep(200);
  w.check('a page isn’t opened', await t.see('can’t show this kind of file', 'dialog')); await t.key('Escape');
  await t.click(`(document.querySelectorAll('.almail-file')[1])`); await sleep(400); w.check('a drawing is only a picture', await t.js(`!!document.querySelector('.almail-look img')&&typeof top.hacked==='undefined'`)); await t.key('Escape');
  // Answering one of them
  await t.click(t.row('Evil 6')); await sleep(200); await t.key('r'); await w.until('it is answered', () => t.js(`!!${app}.writer?.d.old`)); await t.click('.almail-dots'); await sleep(300); await t.click(t.button('Put it into the text')); await sleep(200);
  w.check('still nothing ran', await t.js(`typeof top.hacked==='undefined'&&!document.querySelector('.almail-text script,.almail-text img[onerror]')`));
  // Pasting
  await t.js(`(()=>{const d=new DataTransfer();d.setData('text/html','<b onclick="top.hacked=40">bold</b><img src=x onerror=top.hacked=41><script>top.hacked=42</script><a href="javascript:top.hacked=43">l</a><p style="position:fixed">end</p>');d.setData('text/plain','x');const e=document.querySelector('.almail-text');e.focus();getSelection().selectAllChildren(e);e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`); await sleep(200);
  w.check('what is pasted is cleaned', await t.js(`(()=>{const e=document.querySelector('.almail-text');return e.querySelector('b')&&!/onclick|onerror|script|position/.test(e.innerHTML)&&typeof top.hacked==='undefined'})()`), await t.js(`document.querySelector('.almail-text').innerHTML`));
  w.quiet = null;
});
