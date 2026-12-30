// Somebody new makes an Allodial Key: words on paper and a password. After that the password is enough.
import { live, R, sleep, textOf } from './live.mjs';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
await live('start', 7414, async (w) => {
  const A = await w.browser(), a = await A.window(), pass = 'four quiet hedgehogs';
  const h1 = (p = a) => p.js(`$('dialog.start h1')?.textContent`), hint = (p = a) => p.js(`$('dialog .hint').textContent`), opened = (p) => () => p.js(`S.ready&&!$('dialog.start')`);
  const fill = async (p, ...texts) => { for (const [i, t] of texts.entries()) await p.js(`(()=>{const f=document.querySelectorAll('dialog .secret')[${i}];f.value=${JSON.stringify(t)};f.dispatchEvent(new Event('input'))})()`); };
  const type = async (p, t) => { await p.js(`(()=>{const f=$('dialog textarea');f.value=${JSON.stringify(t)};f.dispatchEvent(new Event('input'))})()`); await p.click(p.text('Continue', 'dialog')); };
  const choose = async (p, t) => { await w.until('it asks for a password', async () => await h1(p) === 'Choose a password'); await fill(p, t, t); await p.click(p.text('Continue', 'dialog')); };
  /** To a new key, from the first page or from where one goes back to. */
  const state = (p) => p.js(`[location.href,document.readyState,document.body?.innerText.slice(0,300),typeof S==='undefined'?'no S':[S.ready,JSON.stringify(S.trouble||null)],typeof PROGRAMS,performance.getEntriesByType('resource').filter((e)=>!e.responseEnd||e.responseStatus!==200).map((e)=>e.name).slice(0,5)]`).catch(String);
  const make = async (p) => { if (await h1(p) === 'Your files, and only yours') await p.click(p.text('This is my first one', 'dialog')); for (const t of ['An account you own', 'One key for any website']) if (await h1(p) === t) await p.click(p.text('Next', 'dialog')); await p.click(p.text('On this computer', 'dialog')); };
  /** The points have become the words, and the land around them is closed. */
  const words12 = (p) => w.until('there are words', () => p.js(`$('dialog.start h1').textContent==='These 12 words are your key'&&!$('.waits')&&!!$('.keyland.whole')`));
  const dark = (p) => p.js(`[$('dialog.start').classList.contains('key'),getComputedStyle($('dialog.start')).colorScheme].join()`);
  const answer = (p, ...l) => p.js(`document.querySelectorAll('.askfor input').forEach((f,i)=>{f.value=${JSON.stringify(l)}[i]})`), which = (p) => p.js(`[...document.querySelectorAll('.askfor i')].map(e=>+e.textContent)`);
  await w.until('it starts with a question', async () => await h1() === 'Your files, and only yours'); await a.shot('start-welcome');
  // A random source that doesn't work gives no key at all.
  await A.inWorker(`(()=>{self.right=crypto.getRandomValues.bind(crypto);self.drawn=[];self.how=(b)=>b;crypto.getRandomValues=(b)=>{self.how(b);if(b.length===32)self.drawn.push([...b]);return b}})()`);
  for (const [n, how] of [['gives nothing', '(b)=>b'], ['always gives the same', '(b)=>b.fill(7)'], ['only counts', '(b)=>{b.fill(0);b[0]=self.n=(self.n||0)+1;return b}']]) {
    await A.inWorker(`self.how=${how},1`); await make(a);
    await w.until(`no key from a source that ${n}`, async () => await h1() === 'No key was made' && !(await a.js(`!!$('.words')`))); await a.click(a.text('Back', 'dialog'));
  }
  const N = await w.browser(), none = await N.window(); await w.until('one without any source asks too', async () => await h1(none) === 'Your files, and only yours');
  await N.inWorker(`crypto.getRandomValues=()=>{throw new Error('gone')},1`); await make(none); await w.until('and gets no key either', async () => await h1(none) === 'No key was made' && !(await none.js(`!!$('.words')`))); await none.shot('start-nokey');
  w.errors.length = 0; // it complains about that, as it should
  await A.inWorker(`self.how=self.right,self.drawn=[],1`); await a.js(`(()=>{const f=real.keys.newWords,F=Float64Array;window.Float64Array=class extends F{constructor(x){super(x);window.mixed=[...x]}};})()`);
  await a.shot('start-where'); w.check('it says beforehand that nobody can reset it', await h1() === 'Your key is 12 words' && /nobody can reset them/.test(await a.js(`$('.strong').textContent`))); w.check('it is dark where the key is', await dark(a) === 'true,dark', await dark(a)); await a.click(a.text('On a signing device', 'dialog')); await a.shot('start-signer'); await a.click(a.text('Back', 'dialog')); await make(a);
  await a.shot('start-made'); w.check('no word is there before the points have come', await a.js(`!!$('.keyland.forms')&&!$('.there')`)); await words12(a); await sleep(900); await a.shot('start-words');
  const words = await a.js(`[...document.querySelectorAll('.words li')].map(l=>l.textContent)`);
  w.check('twelve, and not the example', words.length === 12 && words.join(' ') !== 'legal winner thank year wave sausage worth useful legal winner thank yellow', words);
  // The words on the screen are made again here from what the browser's own source gave, without any code of Drive.
  const sha = (...b) => { const c = createHash('sha256'); for (const x of b) c.update(x); return c.digest(); }, drawn = JSON.parse(await A.inWorker('JSON.stringify(self.drawn)')).map((b) => Buffer.from(b)), mixed = await a.js('window.mixed');
  const tag = sha('allodial-suite/new-words'), entropy = sha(tag, tag, ...drawn, Buffer.from(new Float64Array(mixed).buffer)).subarray(0, 16), list = readFileSync(R + '/core/src/bip39-english.txt', 'utf8').trim().split(/\s+/);
  const bits = [...entropy, sha(entropy)[0]].map((x) => x.toString(2).padStart(8, '0')).join('');
  w.check('they come from the random source of the browser, 512 bits of it', drawn.length === 2 && words.join(' ') === Array.from({ length: 12 }, (_, i) => list[parseInt(bits.slice(i * 11, i * 11 + 11), 2)]).join(' '), [drawn.length, words]);
  w.check('and from when and where the mouse moved', mixed.length >= 8 && new Set(mixed).size > 3, mixed);
  // Many keys: none twice, and every word about as often as it should be.
  const many = JSON.parse(await A.inWorker(`JSON.stringify(Array.from({length:20000},()=>words(call('newWords',new Bytes()))))`)), seen = new Map(); for (const k of many) for (const x of k.split(' ').slice(0, 11)) seen.set(x, (seen.get(x) || 0) + 1);
  const chi = list.reduce((n, x) => n + ((seen.get(x) || 0) - 220000 / 2048) ** 2 / (220000 / 2048), 0); w.check(`20,000 keys, all different and spread evenly (${Math.round(chi)}, 2047 expected)`, new Set(many).size === 20000 && Math.abs(chi - 2047) < 6 * 64, chi);
  const corners = await a.js(`$('.keyland .ground').getAttribute('d')`); await a.click(a.text('Back', 'dialog')); await make(a); w.check('the words are there at once the second time', await a.js(`!$('.waits')&&!$('.keyland.forms')`)); await words12(a); w.check('and the words lie on the same land', corners === await a.js(`$('.keyland .ground').getAttribute('d')`)); await w.until('going back and forth keeps the words, as they may be on paper', async () => (await a.js(`[...document.querySelectorAll('.words li')].map(l=>l.textContent).join(' ')`)) === words.join(' '));
  // Everything that the page says or holds, without its name, its own two sentences and “word 3”, which have words in them that a key can have too, such as “paper”.
  const others = async (t) => { const [says, held] = await t.js(`(()=>{const d=$('dialog.start');return [d.innerText,[...d.querySelectorAll('*')].flatMap((e)=>[e.value,e.placeholder,e.title,e.getAttribute('aria-label'),e.getAttribute('aria-description')]).filter(Boolean).join(' ')]})()`), own = [/^Allodial Key$/m, /Type three words of your key/, /Look at your paper and type word \d+, word \d+ and word \d+\. After that the app forgets your key, and nobody can show it to you again\./]; w.check('the page says what it should', own.every((x) => x.test(says))); return `${own.reduce((x, o) => x.replace(o, ' '), says)} ${held}`.toLowerCase().replace(/\bword \d+/g, ' ').split(/[^a-z]+/); };
  // Three of them come back from the paper, others each time, and there is no way around it.
  const times = []; for (let i = 0; i < 6; i++) { await a.click(a.text('My key is on paper', 'dialog'), { wait: 250 }); times.push(await which(a)); if (!i) await a.shot('start-which'); { const there = await others(a), found = there.filter((x) => list.includes(x)); w.check('no word that a key can have is on that page', !found.length && await a.js(`!$('.words')`), found); } if (i < 5) await a.click(a.text('Back', 'dialog'), { wait: 250 }); }
  w.check('three different ones, in order', times.every((t) => t.length === 3 && t[0] < t[1] && t[1] < t[2] && t[0] > 0 && t[2] < 13), times); w.check('and others after each look at the words', times.slice(1).every((t, i) => !t.some((n) => times[i].includes(n))), times);
  const ask = times.at(-1), right = ask.map((n) => words[n - 1]), odd = list.find((x) => !words.includes(x));
  w.check('nothing lets somebody put it off', !/later|skip|remind/i.test(await a.js(`$('dialog.start').textContent`)));
  await a.click(a.text('Continue', 'dialog')); w.check('an empty one is noticed', (await hint()).startsWith(`Word ${ask[0]} is missing`), await hint());
  await answer(a, right[0], odd, right[2]); await a.click(a.text('Continue', 'dialog')); w.check('a wrong one is noticed', (await hint()).includes(`isn’t word ${ask[1]}`), await hint()); await a.shot('start-wrong');
  await answer(a, right[1], right[0], right[2]); if (right[0] !== right[1]) { await a.click(a.text('Continue', 'dialog')); w.check('and so are two in the wrong order', (await hint()).includes(`isn’t word ${ask[0]}`), await hint()); }
  // With the keyboard, and only the first four letters.
  await answer(a, '', '', ''); await a.click('.askfor input'); for (const [i, x] of right.entries()) { await a.type(x.slice(0, 4)); if (!i) w.check('what was wrong is gone once somebody types', !(await hint()).trim(), await hint()); if (i < 2) { await a.key(' '); w.check('the letters become the word', (await a.js(`document.querySelectorAll('.askfor input')[${i}].value`)) === x); } } await a.key('Enter');
  await w.until('it asks for a password', async () => await h1() === 'Choose a password'); await a.shot('start-password');
  for (const [one, two, says] of [['short', 'short', /12 characters/], ['aaaaaaaaaaaaaaa', 'aaaaaaaaaaaaaaa', /easy to guess/], [pass, pass + '!', /aren’t the same/]]) { await fill(a, one, two); await a.click(a.text('Continue', 'dialog')); w.check(`not ${one}, ${two}`, says.test(await hint()), await hint()); }
  await fill(a, pass, pass); await a.click(a.text('Continue', 'dialog'));
  await w.until('it says what a hot seed is', async () => await h1() === 'This is a hot seed'); await sleep(400); await a.shot('start-hot'); const hot = () => a.js(`$('dialog.start').textContent`);
  w.check('and that the words never go into a signing device', /Don’t type these 12 words into a signing device/.test(await hot())); w.check('it promises no move that isn’t built', /We’re building a way/.test(await hot()) && !/at any time/.test(await hot())); w.check('it is still dark there', (await dark(a)).startsWith('true'), await dark(a));
  await a.click(a.text('What a signing device is', 'dialog')); await w.until('it says what a signing device is', async () => await h1() === 'What a signing device is' && !/It’s ready/.test(await hot())); await a.click(a.text('Back', 'dialog')); await w.until('and leads back', async () => await h1() === 'This is a hot seed'); await a.click(a.text('Continue', 'dialog'));
  await w.until('the key opens Drive', async () => await h1() === 'Your key now opens Drive'); await sleep(900); await a.shot('start-opens'); await sleep(1500);
  w.check('and it waits until somebody has read it', await h1() === 'Your key now opens Drive'); w.check('it says that the words are gone', (await a.js(`$('dialog.start').textContent`)).includes('Your key is only on your paper now')); w.check('and it is light again', (await dark(a)).startsWith('false'), await dark(a)); const small = await a.js(`$('.opened .mark').innerHTML`); w.check('nothing on the page has them', !(await a.js(`document.documentElement.innerHTML`)).includes(words.slice(0, 3).join(' ')) && await a.js(`!$('.words')`));
  await a.click(a.text('Open Drive', 'dialog')); await w.until('it is open', opened(a)); await a.shot('start-open');
  await a.add([['Mine.txt', 'under my own key']]); await a.safe();
  w.check('it says that it is early', (await a.js(`$('.low p').textContent`)).startsWith('An early version'));
  // a second window, and the page again, need nothing
  const a2 = await A.window(); await w.until('another window is open at once', opened(a2));
  await a.load(); await w.until('and so is the page when it is loaded again beside it', opened(a)); await a2.close();
  // the next start
  await a.load(); await w.until('alone it asks for the password', async () => await h1() === 'Welcome back'); await a.shot('start-locked');
  await fill(a, 'four quiet hedgehog'); await a.click(a.text('Open', 'dialog')); await w.until('a wrong one doesn’t open it', async () => /isn't the password/.test(await hint())); w.check('and nothing is', !(await a.js('S.ready||false')));
  const t = Date.now(); await fill(a, pass); await a.click(a.text('Open', 'dialog')); await w.until('the right one does', opened(a)); w.check(`in ${Date.now() - t} ms`, Date.now() - t < 8000); w.check('with everything', (await a.names()).join() === 'Mine.txt');
  // Neither the words, the password nor the key are in what the browser has on the disk.
  await sleep(1500); const root = JSON.parse(await A.inWorker(`words(call('roots'))`)), keys = root.match(/.{64}/g).map((k) => Buffer.from(k, 'hex')); w.check('there is a key to look for', keys.length > 0);
  const files = readdirSync(A.prof, { recursive: true }).map((f) => `${A.prof}/${f}`).filter((f) => { try { return statSync(f).isFile(); } catch { return false; } });
  const found = files.filter((f) => { let b; try { b = readFileSync(f); } catch { return false; } return [words.join(' '), pass, root, ...keys].some((x) => b.includes(x)); }); w.check('nothing of it is on the disk', files.length > 20 && !found.length, found);
  // another browser, with the words typed
  const B = await w.browser(), b = await B.window(); await w.until('the other one asks', () => b.js(`!!$('dialog.start')`));
  await b.click(b.text('I’ve used', 'dialog')); await b.shot('start-have'); await b.click(b.text('On paper', 'dialog')); await type(b, words.slice(0, 11).join(' ') + ' zebr');
  await w.until('a word that isn’t one is noticed', async () => /word 12/i.test(await hint(b))); await b.shot('start-typed');
  await type(b, ' ' + words.join('  ').toUpperCase() + ' '); await choose(b, 'another good password'); await w.until('the file is there', async () => (await b.names()).join() === 'Mine.txt' && await textOf(b, 'Mine.txt') === 'under my own key');
  await b.add([['Also.txt', 'x']]); await b.safe();
  // forgotten, so the words it is, and a new password
  await sleep(2000); await b.load(); await w.until('it asks for its own', async () => await h1(b) === 'Welcome back'); await b.click(b.text('I forgot it', 'dialog'));
  await type(b, 'legal winner thank year wave sausage worth useful legal winner thank yellow'); await w.until('other words don’t do', async () => /aren’t the key that Drive was opened with/.test(await hint(b)));
  await type(b, words.join(' ')); await choose(b, 'the third password'); await w.until('it is open again', opened(b)); await sleep(2000);
  await b.load(); if (!(await w.until('from then on', async () => await h1(b) === 'Welcome back'))) w.check('it says something else', false, await state(b)); await fill(b, 'another good password'); await b.click(b.text('Open', 'dialog')); await w.until('the old one is over', async () => /isn't the password/.test(await hint(b))); await fill(b, 'the third password'); await b.click(b.text('Open', 'dialog')); await w.until('and the new one opens it', opened(b));
  // words that open nothing say so
  const O = await w.browser(), o = await O.window(); await w.until('one more asks', () => o.js(`!!$('dialog.start')`)); await o.click(o.text('I’ve used', 'dialog')); await o.click(o.text('I’m not sure', 'dialog')); await o.shot('start-unsure'); await o.click(o.text('There is nothing', 'dialog')); await o.shot('start-nowhere'); await o.click(o.text('Back', 'dialog')); await o.click(o.text('I found', 'dialog')); await o.click(o.text('On paper', 'dialog'));
  await type(o, 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'); await choose(o, 'a fourth password'); await w.until('it says that nothing is there', async () => await h1(o) === 'Your Allodial Key opens this too'); await o.shot('start-nothing'); w.check('with the drawing of these words, as Allodial Key has them', await o.js(`(()=>{const e=document.createElement('span');e.innerHTML=KeyMark.small(KeyMark.read('2e34986266b3855a7b297d6c5bfb2763'));return e.isEqualNode($('.opened .mark'))||e.innerHTML===$('.opened .mark').innerHTML})()`)); w.check('which isn’t the one of the other key', small && small !== await o.js(`$('.opened .mark').innerHTML`));
  await o.unwatched(() => o.click(o.text('Try another key', 'dialog'), { wait: 900 })); if (!(await w.until('and one can try others', async () => await h1(o) === 'Your files, and only yours'))) w.check('it says something else', false, await state(o));
  // somebody with the test words sees none of it
  const T = await w.browser(), test = await T.window(); await test.ready(); w.check('test words show nothing of it', (await test.names()).length === 0 && (await test.js(`$('.low p').textContent`)).includes('test words'));
  // stolen, which takes the words, since the stolen one may have the password
  await a.js(`go('computers')`); await sleep(600); w.check('the settings say what kind of key it is', /Hot seed, made on this computer/.test(await a.js(`$('.kind').textContent`)) && !(await a.js(`!!$('.kind .quiet')`)), await a.js(`$('.kind')?.textContent`)); const other = await a.js(`S.computers.find(c=>!c.here).id`);
  await a.js(`stolen(S.computers.find(c=>c.id===${other}))`); await sleep(500); await a.click(a.text('Put nothing back', 'dialog')); await a.shot('start-again');
  await type(a, words.join(' ')); await a.click(a.text('Lock it out', 'dialog')); await w.until('it is locked out', () => a.js(`$('dialog h2')?.textContent.endsWith('is locked out')`), 15000); await a.click(a.text('Done', 'dialog'));
  await w.until('the other one asks for the new key', () => b.js(`$('dialog h2')?.textContent==='There is a new key'`), 15000);
  await b.click(b.text('Use the new key', 'dialog')); await type(b, words.join(' ')); await w.until('and has it', () => b.js(`!$('dialog')&&!S.over`), 15000); await b.add([['After.txt', 'y']]); await b.safe();
  await w.until('they go on together', async () => { await a.js(`S.view==='files'||go('files')`); return (await a.names()).includes('After.txt'); }, 15000);
  await sleep(2000); await a.load(); await w.until('the password goes along with the new key', async () => await h1() === 'Welcome back'); await fill(a, pass); await a.click(a.text('Open', 'dialog')); await w.until('and opens it', async () => await opened(a)() && await a.js('S.generation===1'));
  // forgetting. Without a server nothing speaks of one.
  const asks = (p, x) => p.js(`(()=>{const was=S.safe;S.safe=false;forgetHere(${x});S.safe=was;const d=[...document.querySelectorAll('dialog')].pop(),t=d.innerText;d.shut();return t})()`);
  for (const x of [false, true]) { const t = await asks(b, x); w.check('it says that something isn’t saved yet', /isn’t saved yet is lost|isn’t is lost/.test(t) && !/server/.test(t), t); }
  await sleep(500);
  await b.js(`go('computers')`); await sleep(400); await b.js(`${b.text('Forget everything here', '#page')}.scrollIntoView()`); await b.shot('start-forget'); await b.click(b.text('Forget everything here', '#page')); await b.unwatched(() => b.click(b.text('Forget it', 'dialog'), { wait: 900 }));
  await w.until('it asks again', async () => await h1(b) === 'Your files, and only yours');
  const left = await b.js(`(async()=>{let n=0;for(const {name} of await indexedDB.databases()){const d=await new Promise(r=>{const q=indexedDB.open(name);q.onsuccess=()=>r(q.result)});for(const s of d.objectStoreNames)n+=await new Promise(r=>{const q=d.transaction(s).objectStore(s).count();q.onsuccess=()=>r(q.result)});d.close()}return n})()`);
  w.check('nothing is left in the browser', left === 0, left);
});
