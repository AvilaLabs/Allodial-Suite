// Pasting from Word, Google Docs and web pages, copying inside of the editor, and markup that means harm.
//   node web/docs/tests/paste.mjs
import { live, sleep, CTRL, SHIFT } from './live.mjs';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAIAAAB1kpiRAAAAEUlEQVR4nGMQTPDHgxgGrzQATCItAX9aEX8AAAAASUVORK5CYII=';
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15"><style><!-- p.MsoNormal {margin:0;font-size:11.0pt} --></style></head><body lang=EN-US><!--StartFragment-->
<h1>A heading<o:p></o:p></h1><p class=MsoNormal><span style='font-size:11.0pt;font-family:"Calibri"'>Plain <b>bold</b> and <span style='color:red;mso-themecolor:accent2'>red</span>
text&nbsp;here<o:p></o:p></span></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>First<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:1.0in;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp; </span></span><![endif]>Inner</p>
<p class=MsoListParagraphCxSpLast style='mso-list:l1 level1 lfo2'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·<span>&nbsp; </span></span><![endif]>Dot</p>
<table class=MsoTableGrid border=1><tr><td colspan=2><p class=MsoNormal>Wide</p></td></tr><tr><td><p class=MsoNormal>a</p></td><td><p class=MsoNormal>b</p></td></tr></table>
<p class=MsoNormal align=center style='text-align:center'>Middle <span style='font-size:20.0pt'>big</span></p><!--EndFragment--></body></html>`;
const GOOGLE = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1234"><h2 dir="ltr" style="line-height:1.38"><span style="font-size:16pt;font-family:Arial,sans-serif;color:#000000;font-weight:400;">From Google</span></h2><p dir="ltr"><span style="font-size:11pt;color:#000000;font-weight:400;font-style:normal;text-decoration:none;">Some </span><span style="font-size:11pt;color:#000000;font-weight:700;">bold</span><span style="font-size:11pt;font-weight:400;font-style:italic;"> slanted</span> <a href="https://example.org/" style="text-decoration:none"><span style="font-size:11pt;color:#1155cc;font-weight:400;text-decoration:underline;">link</span></a></p><ul style="margin-top:0"><li dir="ltr" aria-level="1" style="list-style-type:disc;font-size:11pt"><p dir="ltr" role="presentation"><span style="font-size:11pt;font-weight:400">one</span></p></li><ul><li dir="ltr" aria-level="2" style="font-size:11pt"><p dir="ltr" role="presentation"><span style="font-size:11pt;font-weight:400">two</span></p></li></ul></ul><ul><li role="checkbox" aria-checked="true" aria-level="1"><img src="data:image/png;base64,xx" aria-roledescription="checkbox"/><p role="presentation" style="display:inline-block"><span style="font-weight:400">ticked</span></p></li></ul><br><p dir="ltr"><span style="font-size:11pt;background-color:#ffff00;font-weight:400">marked</span></p></b><br class="Apple-interchange-newline">`;
const PAGE = `<html><body><article><h1 style="color:rgb(200,0,0);font-size:40px">A page</h1>
  <div>Text in a <strong>box</strong>   with
     spaces and <a href="https://example.org/a?b=c&amp;d">a link</a>.<br>Next line</div>
  <ol start="3"><li>three<li>four<ul><li>under</ul></ol>
  <blockquote><p>Said by someone</p></blockquote><pre><code class="x">let a = 1;
  let b = 2;
</code></pre><p>Code <code>inline</code>, H<sub>2</sub>O</p>
  <table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>
  <img src="https://tracker.example/x.png" width="300"><img src="${PNG}" alt="Mine"></article></body></html>`;
const EVIL = `<img src=x onerror="window.hurt=1"><script>window.hurt=1</script><svg onload="window.hurt=1"><style>*{display:none!important}</style><iframe src="javascript:window.hurt=1"></iframe><a href="javascript:window.hurt=1">bad</a><a href=" java&#10;script:window.hurt=1">worse</a><a href="data:text/html,<script>window.hurt=1</script>">data</a><p onclick="window.hurt=1" style="background:url(https://tracker.example/a)">text &lt;img src=x onerror=window.hurt=1&gt;</p><math><mtext><table><mglyph><style><img src=x onerror=window.hurt=1></style></table></mtext></math><form action="https://x"><input value=hidden><button>b</button></form>${'<div>'.repeat(3000)}deep`;

await live('paste', 7503, async (w) => {
  const t = await w.window(), { check } = w;
  const paste = async (html, text = '') => { await t.js(`{const d=new DataTransfer();${html ? `d.setData('text/html',${JSON.stringify(html)});` : ''}d.setData('text/plain',${JSON.stringify(text)});Docs.now().edit.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}`); await sleep(80); };
  const fresh = async () => { await t.open(''); await t.click('.docs-leaf'); };
  const is = async (name, want) => { const l = await t.js(`Docs.now().doc.blocks.map(b=>Docs.format.lineOf(b).replace(/"id":"[^"]*",?/g,'').replace(/\\["[a-z0-9]{10}",(\\d+)\\]/g,'$1').replace(/"pic":"[^"]*"/,'"pic"').replace(/"looks":\\{"\\w+":\\{"of":\\["\\w+","\\w+"/g,'"looks":{"B":{"of":["A","B"'))`); let i = 0; while (i < want.length && l[i] === want[i]) i++; check(name, i === want.length && l.length === want.length, [i, l[i], want[i], l.length, want.length]); };

  await fresh(); await paste(WORD);
  await is('Word', ['{"style":"h1","text":["A heading"]}', '{"text":["Plain ",["bold",{"b":1}]," and ",["red",{"color":"#ff0000"}]," text here"]}', '{"list":"number","text":["First"]}', '{"list":"bullet","level":1,"text":["Inner"]}', '{"list":"bullet","text":["Dot"]}',
    '{"kind":"table","cols":[100,100],"rows":[{"looks":{"B":{"of":["A","B"]}},"cells":[[{"text":["Wide"]}],[{}]]},{"cells":[[{"text":["a"]}],[{"text":["b"]}]]}]}', '{"align":"center","text":["Middle ",["big",{"size":20}]]}']);
  await t.shot('paste-word');
  await fresh(); await paste(GOOGLE);
  await is('Google Docs', ['{"style":"h2","text":["From Google"]}', '{"text":["Some ",["bold",{"b":1}],[" slanted",{"i":1}]," ",["link",{"link":"https://example.org/"}]]}', '{"list":"bullet","text":["one"]}', '{"list":"bullet","level":1,"text":["two"]}', '{"list":"check","done":1,"text":["ticked"]}', '{}', '{"text":[["marked",{"mark":"#ffff00"}]]}']);
  await fresh(); await paste(PAGE);
  await is('a web page', ['{"style":"h1","text":["A page"]}', '{"text":["Text in a ",["box",{"b":1}]," with spaces and ",["a link",{"link":"https://example.org/a?b=c&d"}],".\\nNext line"]}', '{"list":"number","start":3,"text":["three"]}', '{"list":"number","text":["four"]}', '{"list":"bullet","level":1,"text":["under"]}', '{"style":"quote","text":["Said by someone"]}', '{"style":"code","text":["let a = 1;"]}', '{"style":"code","text":["  let b = 2;"]}', '{"text":["Code ",["inline",{"code":1}],", H",["2",{"up":"sub"}],"O"]}',
    '{"kind":"table","head":1,"cols":[100,100],"rows":[{"cells":[[{"text":["A"]}],[{"text":["B"]}]]},{"cells":[[{"text":["1"]}],[{"text":["2"]}]]}]}', '{"text":[{"pic","w":10,"h":8,"alt":"Mine"}]}']);
  check('it says what was left out', /image linked from the web/.test(await t.js(`document.querySelector('.docs-says')?.textContent||''`)), await t.js(`document.querySelector('.docs-says')?.textContent||''`));
  await t.shot('paste-web');

  await fresh(); await paste('<p>So <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>a</mi></mrow><annotation encoding="application/x-tex">\\frac{a}{b}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">ab</span></span> and <math><msup><mi>x</mi><mn>2</mn></msup></math></p><hr><table><caption>Prices</caption><tr><td rowspan="2">A</td><td align="right">1</td></tr><tr><td>2</td></tr></table>');
  const eqs = await t.js(`Docs.now().doc.blocks[0].runs.map(r=>r.o?.eq||r.t).join('|')`);
  check('equations, a line, and cells over two rows', eqs === 'So |\\frac{a}{b}| and |x^{2}' && await t.js(`(()=>{const [p,h,c,t]=Docs.now().doc.blocks,g=Docs.edit.regionsOf(t).at;return h.kind==='rule'&&c.a.style==='caption'&&g[0][0].down===2&&t.rows[1].cells[1][0].runs[0].t==='2'&&t.rows[0].cells[1][0].a.align==='right'})()`), eqs);

  await fresh(); await paste(EVIL); await sleep(200);
  check('nothing harmful runs', (await t.js(`window.hurt`)) === undefined);
  check('no bad links, and the words stay', await t.js(`!JSON.stringify(Docs.now().doc.blocks).includes('"link"')&&Docs.write.text(Docs.now().doc).includes('<img src=x')`), await t.js(`Docs.write.text(Docs.now().doc)`));
  await t.js(`{const F=Docs.format;const d=F.make({blocks:[F.para('a1',F.NORMAL,[F.run('x')])]});const s=new TextDecoder().decode(F.write(d)).replace('"text":["x"]','"text":[["x",{"link":"javascript:window.hurt=1","color":"red;background:url(https://t.example)","comments":["__proto__"]}],"<img src=x onerror=window.hurt=1>"]');Docs.page.show(new TextEncoder().encode(s),'Evil')}`); await sleep(300);
  check('a file that means harm', await t.js(`window.hurt===undefined&&!document.querySelector('.docs-edit a,.docs-edit img')&&document.querySelector('.docs-edit').textContent.includes('<img src=x')`));

  // Plain text, and into the middle of something.
  await fresh(); await paste('', 'one\ntwo\r\nthree');
  check('plain text', (await t.lines()).join('|') === 'one|two|three', await t.lines());
  await t.open('Hello world\n\n- item'); await t.at(0, 6); await paste('<b>big</b> ', 'big ');
  check('into a line', (await t.md()).startsWith('Hello **big**world') || (await t.md()).startsWith('Hello **big** world'), await t.md());
  await t.at(0, 0, 0, 5); await paste('', 'https://example.org/x');
  check('an address over words makes a link', (await t.md()).startsWith('[Hello](https://example.org/x)'), await t.md());

  // Copying inside of the editor keeps everything, and other programs get HTML and text.
  await t.open('# Title\n\n## Head\n\n- [x] done **bold**\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nEnd[^1].\n\n[^1]: Note.');
  const got = await t.js(`(()=>{const e=Docs.now();const all=Docs.edit.places(e.doc).all.filter(p=>!p.story),z=all[all.length-1];e.go({id:all[0].id,at:0},{id:z.id,at:5});window.D=new DataTransfer();e.edit.dispatchEvent(new ClipboardEvent('copy',{clipboardData:D,bubbles:true,cancelable:true}));return [D.getData('text/plain'),D.getData('text/html').slice(0,3000),[...D.types]]})()`);
  check('copied as text', got[0].includes('Title') && got[0].includes('[x] done bold') && got[0].includes('a\tb'), got[0]);
  check('and as HTML', /<h2>Head<\/h2>|<h1>Head<\/h1>/.test(got[1]) && got[1].includes('<strong>bold</strong>'), got[1]);
  const before = await t.md();
  await t.js(`{const e=Docs.now();const all=Docs.edit.places(e.doc).all.filter(p=>!p.story),z=all[all.length-1];e.go({id:z.id,at:Docs.format.length(Docs.edit.get(e.doc,z.id).runs)});e.enter();e.edit.dispatchEvent(new ClipboardEvent('paste',{clipboardData:D,bubbles:true,cancelable:true}))}`); await sleep(100);
  const after = await t.md();
  check('and pasted the same', after.split('- [x] done **bold**').length === 3 && after.split('| 1 | 2 |').length === 3 && after.includes('[^2]: Note.'), after);
  check('ids stay unique', await t.js(`(()=>{const a=Docs.edit.places(Docs.now().doc).all.map(p=>p.id);return new Set(a).size===a.length})()`));
  await t.js(`{const e=Docs.now();e.edit.dispatchEvent(new ClipboardEvent('cut',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true}))}`);

  // Pictures from files.
  await fresh();
  await t.js(`(async()=>{const b=new Uint8Array(Docs.dataPic(${JSON.stringify(PNG)}).bytes);const d=new DataTransfer();d.items.add(new File([b],'a.png',{type:'image/png'}));d.items.add(new File(['<svg onload="hurt=1"/>'],'b.svg',{type:'image/svg+xml'}));Docs.now().edit.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`); await sleep(300);
  check('a picture from the clipboard', await t.js(`Docs.now().doc.pics.size===1&&!!document.querySelector('.docs-edit img')?.naturalWidth`));
  // A large one is made smaller.
  await t.js(`(async()=>{const c=document.createElement('canvas');c.width=4200;c.height=2100;const x=c.getContext('2d');x.fillStyle='#11604f';x.fillRect(0,0,4200,2100);x.fillStyle='#fff';x.fillRect(400,400,900,900);const b=await new Promise(r=>c.toBlob(r,'image/png'));await Docs.now().addPics([new File([b],'big.png',{type:'image/png'})])})()`); await sleep(500);
  const size = await t.js(`[...document.querySelectorAll('.docs-edit img')].map(i=>[i.naturalWidth,Math.round(i.getBoundingClientRect().width)])`);
  check('a large picture fits the page', size.length === 2 && size.every(([n, s]) => s <= 605), size);
  await t.click('(document.querySelectorAll(".docs-edit img")[1])'); await sleep(80);
  check('a click selects it', await t.js(`!!document.querySelector('.docs-frame')`));
  await t.shot('picture');
  const c = await t.pos('.docs-frame b:nth-child(4)');
  await t.drag(c, [c[0] - 300, c[1] - 100]);
  const small = await t.js(`Math.round(document.querySelectorAll('.docs-edit img')[1].getBoundingClientRect().width)`);
  check('its corner makes it smaller', Math.abs(small - (size[1][1] - 300)) < 8, [size, small]);
  await t.key('Delete'); await sleep(60);
  check('delete takes it away', (await t.js(`document.querySelectorAll('.docs-edit img').length`)) === 1);
  await t.key('z', CTRL); await sleep(60);
  check('undo brings it back', (await t.js(`document.querySelectorAll('.docs-edit img').length`)) === 2);
});
