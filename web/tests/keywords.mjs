// The list of words, the few that are asked for, and the letters for typing them on a phone. The page is only served, and nothing is signed in.
import { live, R, sleep } from './live.mjs';
import { readFileSync } from 'node:fs';
await live('keywords', 7672, async (w) => {
  const A = await w.browser(), a = await A.window(); await w.until('the page is there', () => a.js(`!!$('dialog.start')`));
  const list = readFileSync(R + '/core/src/bip39-english.txt', 'utf8').trim().split(/\s+/);
  w.check('the words are the ones of the engine', JSON.stringify(await a.js('KeyWords.LIST')) === JSON.stringify(list));
  w.check('four letters are enough for each', await a.js(`KeyWords.LIST.every(x=>KeyWords.meant(x)===x&&KeyWords.meant(' '+x.slice(0,4).toUpperCase()+' ')===x)`)); w.check('and nothing else means one', await a.js(`['','a','ab','zebr1','abandonn','xy'].every(x=>!KeyWords.meant(x))`));
  const counts = await a.js(`(()=>{const n=Array(13).fill(0);for(let i=0;i<12000;i++){const s=KeyWords.some(12,3);if(new Set(s).size!==3||s[0]>=s[1]||s[1]>=s[2])return null;for(const x of s)n[x]++}return n})()`);
  w.check('each of the 12 is asked for equally often', counts && counts[0] === 0 && counts.slice(1).every((n) => Math.abs(n - 3000) < 300), counts);
  // the letters
  await a.c('Emulation.setDeviceMetricsOverride', { width: 360, height: 700, deviceScaleFactor: 2, mobile: true });
  await a.js(`(()=>{window.show=(asked)=>{window.said=0;window.p=KeyWords.pad(asked);p.addEventListener('input',()=>said++);$('.card').replaceChildren(h('h1',{},asked?'Type three words of your key':'Type your key'),p)};window.tap=(s)=>{for(const c of s){const b=[...p.querySelectorAll('.letters button')].find(b=>b.textContent===c);if(!b||b.disabled)return c;b.click()}return ''};show()})()`);
  const offers = () => a.js(`[...p.querySelectorAll('.offers button')].map(b=>b.textContent).filter(Boolean)`), value = () => a.js('p.value');
  w.check('a letter that no word goes on with can’t be pressed', await a.js(`tap('zx')`) === 'x'); await a.click(`(p.querySelector('.less'))`);
  await a.js(`tap('dril')`); w.check('four letters offer the word', (await offers()).join() === 'drill' && await value() === ''); await a.js(`tap('l')`); w.check('the fifth finishes it, and doesn’t go into the next', await value() === 'drill' && await a.js(`p.querySelector('.now b').textContent===''`));
  await a.js(`tap('act')`); w.check('a word that others begin with is offered', (await offers()).join() === 'act,action,actor', await offers()); await a.click(`(p.querySelector('.offers button'))`); w.check('and taken when somebody says so', await value() === 'drill act');
  await a.click(`(p.querySelector('.less'))`); w.check('delete goes back into the word before', await value() === 'drill' && await a.js(`p.querySelector('.now b').textContent==='ac'`)); await a.js(`tap('t')`); await a.click(`(p.querySelector('.offers button'))`);
  await a.click(`(p.querySelector('.typed button'))`); w.check('a word can be changed', await value() === 'act'); await a.js(`tap('zebra')`); w.check('in its place', await value() === 'zebra act', await value());
  await a.key('g'); await a.key('r'); await a.key('a'); await a.key('b'); w.check('a keyboard works as well', await value() === 'zebra act grab', await value());
  await a.js(`(p.value='${'legal winner thank year wave sausage worth useful legal winner thank yellow'}',tap('zoo'),p.dispatchEvent(new Event('input')))`); w.check('there is room for 24', await a.js(`p.querySelectorAll('li').length===24&&p.value.split(' ').length===13`), await value()); await sleep(300); await a.shot('keywords-24');
  const fits = () => a.js(`(()=>{const c=$('.card').getBoundingClientRect(),o=[...p.querySelectorAll('button')].map(b=>b.getBoundingClientRect());return c.bottom<=innerHeight+1&&c.top>=0&&o.every(r=>!r.width||r.left>=0&&r.right<=innerWidth)&&document.querySelector('dialog.start').scrollWidth<=innerWidth})()`); w.check('it fits on a small phone', await fits());
  await a.js(`show([2,7,11])`); w.check('or it asks for some', await a.js(`[...p.querySelectorAll('i')].map(e=>e.textContent).join()==='2,7,11'`)); await a.js(`tap('ozone')`); await a.js(`tap('drill')`); await a.js(`tap('grab')`); w.check('it is full then', await a.js(`p.list().join()==='ozone,drill,grab'&&[...p.querySelectorAll('.letters button:not(.less)')].every(b=>b.disabled)`), await a.js('p.list()')); await a.js('p.wrong(1)'); w.check('a wrong one is asked again', await a.js(`p.list().join()==='ozone,,grab'&&p.querySelector('.now i').textContent==='7'`)); await sleep(200); await a.shot('keywords-few'); w.check('and that fits', await fits());
  w.check('Android hears that there are words on the screen', readFileSync(R + '/web/phone/phone.js', 'utf8').includes(`dialog[open] .pad`));
});
