import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { live, sleep, F } from './live.mjs';
await live('find', 7412, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.add([['Shopping.txt', 'milk, bread\nand a ladder for the roof'], ['Roof.txt', 'ask for a price'], ['Long.txt', 'word '.repeat(9000) + 'needle at the end'], ['Big.bin', 1500000]]);
  await a.js(`(()=>{const f={id:real.newId(),type:'folder',v:[],sync:{state:'safe'}},g={id:real.newId(),type:'folder',v:[],sync:{state:'safe'}},e={id:real.newId(),type:'folder',v:[],sync:{state:'safe'}};for(const x of [f,g,e])S.files.set(x.id,x);
    change([[f,{name:'House & Gärten',parent:null,gone:false,size:0}],[g,{name:'Old',parent:f.id,gone:false,size:0}],[e,{name:'Empty',parent:f.id,gone:false,size:0}]],'added');
    change([[${F('Shopping.txt')},{parent:f.id}],[${F('Big.bin')},{parent:g.id}]],'moved');render()})()`);
  await a.safe();
  // another browser has none of the contents yet
  const B = await w.browser(), b = await B.window(); await b.ready();
  const look = async (q) => { await b.js(`search.focus();search.select()`); await b.type(q); };
  await look('roof');
  await w.until('one by its name and one by what is in it', async () => (await b.names()).join() === 'Roof.txt,Shopping.txt');
  w.check('it shows where', await b.js(`${b.item('Shopping.txt')}.querySelector('.where').textContent`) === '… for the roof', await b.js(`${b.item('Shopping.txt')}.querySelector('.where').textContent`));
  await sleep(300); await b.shot('find-pictures'); await b.js(`S.layout='list';render()`); await sleep(400); await b.shot('find-list'); await b.js(`S.layout='pictures';render()`);
  await look('needle'); await w.until('at the end of a long one', async () => (await b.names()).join() === 'Long.txt');
  await look('xyzzy'); await w.until('nothing', () => b.js(`$('#page').textContent.includes('Nothing has “xyzzy” in it')`)); await b.shot('find-nothing');
  await look('ladder'); await a.js(`change([[${F('Roof.txt')},{body:words2body('a ladder too'),size:12,ver:null}]],'edited');render()`);
  await w.until('something new turns up by itself', async () => (await b.names()).join() === 'Roof.txt,Shopping.txt', 15000);
  await b.key('Escape'); await sleep(300);
  // a whole folder
  await b.js(`S.picked.add(${F('House & Gärten')}.id);render()`); await b.click(b.text('Download', '#top, #main, header, body'), { wait: 300 });
  const zip = await w.until('a zip file arrives', () => readdirSync(B.down).find((n) => n.endsWith('.zip')), 15000);
  await sleep(500);
  const at = join(B.down, zip), out = execFileSync('python3', ['-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None
d=z.read('House & Gärten/Old/Big.bin')
print(sorted(z.namelist()),z.read('House & Gärten/Shopping.txt'),len(d),all(x==((i*7+(i>>8))&255) for i,x in enumerate(d)))`, at]).toString().trim();
  w.check('everything is in it', out === `['House & Gärten/', 'House & Gärten/Empty/', 'House & Gärten/Old/', 'House & Gärten/Old/Big.bin', 'House & Gärten/Shopping.txt'] b'milk, bread\\nand a ladder for the roof' 1500000 True`, [zip, out]);
  w.check('its name', zip === 'House & Gärten.zip', zip);
});
