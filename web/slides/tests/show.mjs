// Presenting with keys, mouse and touch, what appears step by step, the speaker's window, and paper.
import { live, SHIFT, sleep } from './live.mjs';

import { writeFileSync } from 'node:fs';
const DECK = `(()=>{const F=Slides.format,X=Slides.edit;let d=F.make({numbers:1});const T=(...t)=>F.text(...t);
const a=X.newSlide(d,'title');a.id='a';a.objects[0]={...a.objects[0],text:T('First')};a.notes=T('Say hello.','Breathe.');
const b={...X.newSlide(d,'content'),id:'b',a:{trans:'push'}};b.objects[0]={...b.objects[0],text:T('Second')};b.objects[1]={...b.objects[1],text:T('One','Two','Three')};b.steps=[{id:'x',a:{on:b.objects[1].id,how:'fade',by:'para'}}];
const S=(x)=>F.object({id:'box',kind:'shape',box:[x,200,100,100],a:{form:'rect',fill:'a1'},text:T('')});
const c={...X.newSlide(d,'blank'),id:'c',objects:[S(100),F.object({id:'k',kind:'text',box:[100,60,400,30],a:{link:'#a'},text:T('To the start')})]},e={...X.newSlide(d,'blank'),id:'e',a:{trans:'move'},objects:[S(700)],steps:[{id:'y',a:{on:'box',how:'move',from:'left',out:1}}]},z={...X.newSlide(d,'blank'),id:'z',a:{skip:1}},q={...X.newSlide(d,'section'),id:'q',a:{trans:'fade'}};
d=X.insert(d,0,a,b,c,z,e,q);return d})()`;
live('show', 7705, async (w) => {
  const p = await w.window(), { check, until } = w, now = () => p.js(`(()=>{const s=Slides.now().around.showing;return s&&[s.slide.id,s.n,s.black,!!s.over].join()})()`), waits = () => p.js(`document.querySelectorAll('.sl-show .sl-screen .waits').length`);
  await p.open(DECK); await sleep(100);
  await p.click('[data-do=show]'); await until('it begins', async () => await now() === 'a,0,,false'); await sleep(300); await p.shot('show-1');
  check('one slide, as large as it fits', await p.js(`(()=>{const r=document.querySelector('.sl-wall').getBoundingClientRect();return Math.abs(r.width-innerWidth)<2||Math.abs(r.height-innerHeight)<2})()`));
  await p.key('ArrowRight'); await sleep(150); await p.shot('show-push'); await sleep(450); check('the next one, with nothing of the list', await now() === 'b,0,,false' && await waits() === 3, [await now(), await waits()]);
  await p.key(' '); await sleep(120); await p.key('PageDown'); check('a clicker brings one after the other', await waits() === 1, await waits());
  await p.key('PageUp'); check('and back', await now() === 'b,1,,false' && await waits() === 2, [await now(), await waits()]);
  await p.click([600, 400]); await p.click([600, 400]); await p.click([600, 400]); await sleep(500); check('a click goes on', await now() === 'c,0,,false', await now());
  await p.key('ArrowRight'); await sleep(200); await p.shot('show-glide'); const mid = await p.js(`(()=>{const e=document.querySelector('.sl-wall').lastElementChild.querySelector('.sl-o[data-id=box]').getBoundingClientRect(),w=document.querySelector('.sl-wall').getBoundingClientRect();return (e.left-w.left)/w.width*960})()`); check('what is on both glides', mid > 100 && mid < 700, mid);
  await sleep(500); check('a skipped slide is not shown', await now() === 'e,0,,false', await now());
  await p.key('Enter'); await sleep(550); check('something goes away', await waits() === 1);
  await p.key('b'); check('B makes it black', await now() === 'e,1,black,false', await now()); await p.shot('show-black'); await p.key('ArrowRight'); check('and any key shows it again', await now() === 'e,1,,false', await now());
  await p.key('l'); await p.mouse('mouseMoved', 500, 300); await sleep(60); check('a pointer', await p.js(`!document.querySelector('.sl-laser').hidden`)); await p.shot('show-pointer'); await p.key('l');
  await p.key('2'); await p.key('Enter'); check('a number and Enter', await now() === 'b,0,,false', await now()); await p.key('Home'); check('Home', await now() === 'a,0,,false'); await p.key('End'); check('End', await now() === 'q,0,,false'); await p.key('ArrowRight'); check('it says when it is over', await now() === 'q,0,,true' && /last/.test(await p.js(`document.querySelector('.sl-cover').textContent`)));
  await p.key('ArrowLeft'); await p.key('3'); await p.key('Enter'); await sleep(60); await p.click(`(document.querySelector('.sl-wall .sl-o[data-id=k]'))`); await sleep(60); check('a link to a slide', await now() === 'a,0,,false', await now());
  for (let i = 0; i < 7; i++) await p.key('ArrowRight'); check('somebody fast sees no leftovers', await p.js(`document.querySelector('.sl-wall').children.length`) === 1, await now());
  if (await now()) await p.key('Escape'); await sleep(200); check('Escape ends it', !await now() && !await p.js(`!!document.querySelector('.sl-show')`));
  // The speaker's window
  await p.js(`Slides.now().go('a')`); await p.key('F5'); await sleep(200); const before = (await p.c('Target.getTargets').catch(() => ({ targetInfos: [] }))).targetInfos.length;
  await p.click([300, 300]); await p.key('Home'); await p.js(`document.querySelector('.sl-show-bar button[aria-label="Speaker view"]').click()`); await sleep(500);
  const other = await p.js(`!!Slides.now().around.showing.other`); w.say(other ? 'the notes are in a window of their own' : 'there was no second window'); void before;
  const v = (e) => p.js(`(()=>{const s=Slides.now().around.showing,v=s.view;return ${e}})()`);
  check('it has the notes, a clock and the next slide', /Say hello/.test(await v('v.textContent')) && /0:0/.test(await v('v.textContent')) && /Second/.test(await v('s.v.then.textContent')), await v('v.textContent'));
  if (other) { await v(`(s.other.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})),1)`); await sleep(100); check('its keys go on in the presentation', await now() === 'b,0,,false', await now()); check('and it has the look of the rest', await v(`s.other.document.styleSheets.length`) >= 2); await v('(s.other.close(),1)'); await sleep(200); check('closing it leaves the presentation', !!await now() && !await v('!!v')); }
  await p.key('Escape'); await sleep(150);
  // Where there can't be a second window
  await p.js(`window.open=()=>null`); await p.js(`Slides.now().go('a')`); await p.key('F5'); await sleep(200); await p.key('s'); await sleep(300); check('the notes are beside the slide', await p.js(`!!document.querySelector('.sl-show.beside .sl-speaker')&&/Say hello/.test(document.querySelector('.sl-speaker').textContent)`)); await p.shot('show-beside');
  await p.key('ArrowRight'); await sleep(500); await p.shot('show-beside-2'); await p.key('s'); check('and go away again', !await p.js(`!!document.querySelector('.sl-speaker')`)); await p.key('Escape'); await sleep(100);
  // By itself
  await p.js(`(()=>{const d=Slides.now(),X=Slides.edit;d.apply(X.slideProps(d.deck,['a'],{wait:0.3}));d.go('a')})()`); await p.key('F5'); await until('a slide that goes on by itself', async () => await now() === 'b,0,,false', 2000); await p.key('Escape');
  // Paper
  await p.js(`Slides.now().around.sheets({})`); await sleep(200);
  const pdf = async (name) => { const { data } = await p.c('Page.printToPDF', { preferCSSPageSize: true, printBackground: true }), b = Buffer.from(data, 'base64'), s = b.toString('latin1'); if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.pdf`, b); return [(s.match(/\/Type\s*\/Page\b/g) || []).length, /\/MediaBox\s*\[([^\]]+)\]/.exec(s)?.[1]]; };
  const one = await pdf('print'); check('a page for each slide that isn’t skipped', one[0] === 5, one); check('as large as a slide', /^0 0 (719|720)(\.\d+)? (404|405)/.test(one[1]), one[1]);
  await p.js(`(()=>{const a=Slides.now().around;a.sheets({notes:true,skipped:true});a.printing=true})()`); await sleep(200); const two = await pdf('print-notes'); check('with the notes', two[0] === 6, two); await p.js(`Slides.now().around.unprint()`);
  // Without motion
  await p.look(false, true); await p.js(`Slides.now().go('b')`); await p.key('F5', SHIFT); await p.key('Home'); await p.key('ArrowRight'); check('nothing moves for who doesn’t want that', await p.js(`document.querySelector('.sl-show').getAnimations({subtree:true}).filter(a=>a.playState==='running').length`) === 0); await p.key('Escape');
});
