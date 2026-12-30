// Your notes while you present: on one screen, on two, without a second window, and on a phone. The screen with the slide shows none of
// them unless you said so.   node web/slides/tests/notes.mjs
import { live, sleep } from './live.mjs';

const DECK = `(()=>{const F=Slides.format,X=Slides.edit;let d=F.make();const T=(...t)=>F.text(...t);
const a={...X.newSlide(d,'title'),id:'a',notes:T('Say hello.','Breathe.')};a.objects[0]={...a.objects[0],text:T('First')};
const b={...X.newSlide(d,'content'),id:'b',notes:T('Name the price.')};b.objects[0]={...b.objects[0],text:T('Second')};
d=X.insert(d,0,a,b);return d})()`;
live('notes', 7716, async (w) => {
  const p = await w.window(), { check, until } = w;
  await p.c('Emulation.clearDeviceMetricsOverride'); await p.open(DECK); await sleep(100);
  const now = () => p.js(`Slides.now().around.showing?.slide.id||''`), begin = async () => { await p.js(`Slides.now().go('a')`); await p.js(`document.querySelector('[data-do=show]').click()`); await until('it presents', async () => await now() === 'a'); };
  /** Everything that can be read on the screen with the slide, and in the window with the notes. */
  const here = () => p.js(`document.querySelector('.sl-show').innerText+[...document.querySelectorAll('.sl-show [aria-label],.sl-show [title]')].map(e=>e.title+e.ariaLabel).join()`), there = () => p.js(`Slides.now().around.showing.other.document.body.innerText`), SAID = /Say hello|Breathe|Name the price/;
  const ask = `document.querySelector('.sl-who')`, view = `document.querySelector('.sl-show .sl-speaker')`, other = () => p.js(`!!Slides.now().around.showing?.other`);
  check('the notes field says nothing that isn’t so', !/only you/i.test(await p.js(`document.querySelector('.sl-notes-text').dataset.prompt`)));

  // Two screens
  await begin(); check('presenting shows no notes', !SAID.test(await here()));
  await p.key('s'); await until('a window opens for them', other); await sleep(300);
  check('nothing changes on the screen with the slide', !SAID.test(await here()) && !await p.js(`!!${view}||!!${ask}`));
  check('and the window says why it is still empty', /your private screen/.test(await there()) && !SAID.test(await there()) && !/Second/.test(await there()), await there());
  const { result: { targetInfos } } = await w.raw('Target.getTargets'), t = targetInfos.find((q) => q.type === 'page' && q.url === 'about:blank' && /^Notes/.test(q.title)), win = t && (await w.raw('Browser.getWindowForTarget', { targetId: t.targetId })).result;
  const shot = async (name) => { if (!process.env.SHOTS || !t) return; const { result: { sessionId } } = await w.raw('Target.attachToTarget', { targetId: t.targetId, flatten: true }), { result } = await w.raw('Page.captureScreenshot', { format: 'png' }, sessionId); if (result?.data) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from(result.data, 'base64')); };
  await shot('notes-hidden');
  const move = async (left) => { await w.raw('Browser.setWindowBounds', { windowId: win.windowId, bounds: { left, top: 40 } }); await sleep(700); };
  const places = () => p.js(`(()=>{const o=Slides.now().around.showing.other;return [screen.isExtended,screen.availLeft,o.screen.availLeft]})()`);
  if (!win || !await p.js('screen.isExtended')) w.say('this browser can’t pretend to have two screens ' + JSON.stringify([await places(), win, targetInfos.map((q) => [q.type, q.url, q.title])]));
  else {
    await move(1500); check('on another screen the notes are there', SAID.test(await there()) && /Second/.test(await there()) && !/Whoever/.test(await there()), [await places(), await there()]); await shot('notes-shown');
    check('and still not where the slide is', !SAID.test(await here()));
    await move(60); check('back beside the slide they hide', !SAID.test(await there()) && /your private screen/.test(await there()), [await places(), await there()]);
  }
  // A program around the page can know it better
  await p.js(`(Slides.apart=true,1)`); await sleep(500); check('a program can say that it is another screen', SAID.test(await there()));
  await p.js(`(Slides.apart=false,1)`); await sleep(500); check('and that it isn’t', !SAID.test(await there()));
  // One screen, and you want them anyway
  await p.js(`(()=>{const d=Slides.now().around.showing.other.document;[...d.querySelectorAll('button')].find(b=>/Show my notes here/.test(b.textContent)).click();return 1})()`); await sleep(100);
  check('if you say so they are shown, and it stays written there who sees them', SAID.test(await there()) && /Notes are visible to anyone who can see this screen/.test(await there()), await there()); await shot('notes-agreed');
  await p.js(`(Slides.apart=true,1)`); await sleep(500); await p.js(`(Slides.apart=false,1)`); await sleep(500); check('that was for this screen, and not for later', !SAID.test(await there()));
  await p.js(`(Slides.apart=true,1)`); await sleep(500); const v = (e) => p.js(`(()=>{const s=Slides.now().around.showing;return ${e}})()`);
  check('a clock and the next slide', /0:\d\d/.test(await there()) && /Second/.test(await v('s.v.then.textContent')));
  await v(`(s.other.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true})),1)`); await sleep(100); check('its keys go on in the presentation', await now() === 'b' && /Name the price/.test(await there()), await now());
  check('it has the look of the rest', await v(`s.other.document.styleSheets.length`) >= 2);
  await v('(s.other.close(),1)'); await sleep(300); check('closing it leaves the presentation', await now() === 'b' && !await v('!!s.view'));
  await p.key('s'); await until('and it opens again', other); await p.key('s'); await sleep(200); check('S closes it', !await other() && await now() === 'b');
  await p.key('s'); await until('once more', other); await p.key('Escape'); await sleep(300); check('ending takes the window along', !(await w.raw('Target.getTargets')).result.targetInfos.some((q) => /^Notes/.test(q.title)) && !await now());
  await p.js(`delete Slides.apart`);

  // No second window
  await p.js(`window.open=()=>null`); await begin(); await p.key('s'); await sleep(100);
  check('without a second window it asks first', !!await p.js(`!!${ask}`) && !SAID.test(await here()) && !await p.js(`!!${view}`)); await p.shot('notes-ask');
  check('and says who would see them', /Anyone who can see this screen would see your notes/.test(await here()));
  await p.key('Enter'); await sleep(60); check('Enter at once means no', !await p.js(`!!${ask}||!!${view}`) && await now() === 'a', await now());
  await p.key('s'); await p.key('Escape'); check('so does Escape, and it goes on presenting', !await p.js(`!!${ask}`) && await now() === 'a');
  await p.key('s'); await p.key('PageDown'); check('a clicker goes on and takes the question away', !await p.js(`!!${ask}||!!${view}`) && await now() === 'b'); await p.key('PageUp');
  await p.key('s'); await p.click([80, 80]); check('a click beside it only takes it away', !await p.js(`!!${ask}`) && await now() === 'a');
  await p.key('s'); await p.click(p.button('Show them here')); await sleep(100); check('if you say so they are next to the slide', await p.js(`!!document.querySelector('.sl-show.beside .sl-speaker')`) && SAID.test(await here()) && /Notes are visible to anyone who can see this screen/.test(await here()), await here()); await p.shot('notes-beside');
  await p.key('ArrowRight'); await sleep(100); check('and go on with it', /Name the price/.test(await here())); await p.key('s'); check('S takes them away', !await p.js(`!!${view}`) && !SAID.test(await here()));
  await p.key('s'); check('and the next time it asks again', await p.js(`!!${ask}&&!${view}`)); await p.key('Escape'); await p.key('Escape'); await sleep(100); check('Escape ends it', !await now());

  // A phone
  await p.size(390, 780, true); await p.c('Emulation.setTouchEmulationEnabled', { enabled: true }); await p.c('Emulation.setEmulatedMedia', { media: '', features: [{ name: 'any-pointer', value: 'coarse' }] }).catch(() => {});
  await p.js(`(window.opens=0,window.open=()=>{opens++;return null},window.matchMedia=((f)=>(q)=>/any-pointer: fine/.test(q)?{matches:false}:/any-pointer: coarse/.test(q)?{matches:true}:f.call(window,q))(matchMedia),1)`);
  await begin(); await p.js(`document.querySelector('.sl-show-bar button[aria-label="Your notes"]').click()`); await sleep(100);
  check('a phone opens no window over the slide and asks', await p.js(`opens`) === 0 && !!await p.js(`!!${ask}`) && !SAID.test(await here())); await p.shot('notes-phone-ask');
  const r = await p.js(`(()=>{const r=${ask}.getBoundingClientRect();return [r.left>=0,r.right<=innerWidth,r.top>=0,r.bottom<=innerHeight]})()`); check('all of the question is on the screen', r.every(Boolean), r);
  await p.js(`${p.button('Show them here')}.click()`); await sleep(100); await p.shot('notes-phone'); check('and then shows them', SAID.test(await here())); await p.key('Escape');
}, ['--screen-info={1360x860}{1360x860}', '--disable-features=BraveBlockScreenFingerprinting']);
