// Two dollars become the sign of bitcoin, and somebody's name and picture reach their other computer.
import { live, sleep } from './live.mjs';
await live('coin', 7439, async (w) => { const A = await w.browser(), a = await A.window(); await a.ready();
  const type = async (s) => { for (const c of s) { await a.c('Input.dispatchKeyEvent', { type: 'keyDown', key: c, text: c, unmodifiedText: c }); await a.c('Input.dispatchKeyEvent', { type: 'keyUp', key: c }); await sleep(25); } };
  const run = async (name, get) => { const see = async (x) => { await sleep(200); return (await a.js(get)).replace(/\u200b|\n/g, ''); };
    await type('a $$'); w.check(`${name}: two become one`, (await see()).endsWith('a ₿'), await see());
    await a.key('Backspace'); w.check(`${name}: Backspace gives them back`, (await see()).endsWith('a $$'), await see());
    await a.key('Backspace'); w.check(`${name}: and then it only deletes`, (await see()).endsWith('a $'), await see());
    await type(' $$5'); w.check(`${name}: and goes on`, (await see()).endsWith('₿5'), await see()); await a.key('Backspace'); w.check(`${name}: later it is an ordinary letter`, (await see()).endsWith('₿'), await see()); };
  const shut = async () => { await a.js(`document.querySelector('dialog.viewer').leave(true)`); await sleep(400); };
  console.log(await a.js(`JSON.stringify([S.who,S.ready,S.how])`)); await a.js(`newFile('doc'),1`); await w.until('Docs is there', () => a.js(`!!$('.docs-edit')`)); await sleep(400); await run('Docs', `$('.docs-edit').textContent`);
  await a.js(`Coin.on=false,1`); await type(' $$'); w.check('it can be turned off', (await a.js(`$('.docs-edit').textContent`)).includes('$$')); await a.js(`Coin.on=true,1`); await shut();
  await a.js(`newFile('sheet'),1`); await sleep(1000); await type('$$5'); await a.key('Enter'); await sleep(200); await a.key('ArrowUp'); await sleep(200); w.check('Sheets reads an amount', await a.js(`(()=>{const v=document.querySelector('dialog.viewer').program;return document.querySelector('.als-bar-field textarea').value})()`).then((s) => /5/.test(s) && !/\$\$/.test(s)), await a.js(`document.querySelector('.als-bar-field textarea').value`)); await a.shot('coin-sheet'); await a.key('ArrowDown'); await run('Sheets', `document.querySelector('.als-bar-field textarea').value`); await a.key('Escape'); await sleep(200); await type('=$$'); await sleep(200); w.check('not in a formula', (await a.js(`document.querySelector('.als-bar-field textarea').value`)) === '=$$'); await a.key('Escape'); await shut();
  await a.js(`openOwn('note'),1`); await sleep(1000); await a.click(`([...document.querySelectorAll('.program button, .program [role=button]')].find((b)=>/Write a note/.test(b.innerText)))`); await sleep(500); await run('Notes', `document.querySelector('.nt-edit').textContent`); await a.key('Escape'); await sleep(400); await shut();
  await a.js(`$('.search input').focus(),1`); await run('a field', `$('.search input').value`); await a.js(`(()=>{const s=$('.search input');s.value='';s.dispatchEvent(new Event('input'));go('files')})()`);
  // The person
  w.check('there is a face', await a.js(`!Me.face.hidden && !!Me.face.querySelector('svg') && Me.string.length===32`), await a.js(`Me.string`));
  await a.click('.me'); await sleep(400); await a.shot('me-first'); await a.click('.mine .who input'); await type('Ada'); await a.key('Enter'); await sleep(400);
  await a.js(`(async()=>{const c=new OffscreenCanvas(900,600),g=c.getContext('2d');g.fillStyle='#284';g.fillRect(0,0,900,600);g.fillStyle='#fc4';g.beginPath();g.arc(450,300,180,0,7);g.fill();window.pic1=await c.convertToBlob({type:'image/png'});return 1})()`);
  await a.click('.me'); await sleep(300); await a.js(`(()=>{const i=$('.mine input[type=file]'),d=new DataTransfer();d.items.add(new File([pic1],'me.png',{type:'image/png'}));i.files=d.files;i.dispatchEvent(new Event('change'))})()`); await sleep(1200); await a.shot('me-set'); await a.key('Escape'); await a.safe();
  w.check('it isn’t among the files', !(await a.names()).some((n) => /alprofile/.test(n)), await a.names());
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer knows the person', () => b.js(`Me.name()==='Ada'&&!!Me.face.querySelector('img')`)); w.check('and has the same string', (await b.js(`Me.string`)) === (await a.js(`Me.string`)));
  await b.click('.me'); await sleep(300); await b.click('.mine .who input'); await b.js(`$('.mine .who input').value=''`); await b.key('Enter'); await w.until('taking the name away reaches the first', () => a.js(`Me.name()===''&&!!Me.face.querySelector('img')`)); w.check('there is one file for it', (await a.js(`[...S.files.values()].filter((f)=>f.type==='profile').length`)) === 1);
});
