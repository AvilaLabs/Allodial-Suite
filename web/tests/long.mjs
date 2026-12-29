// A folder with thousands of files. Only those in sight are drawn, and nobody may notice that: node web/tests/long.mjs
import { live, sleep } from './live.mjs';
const N = 3000, two = (n) => String(n).padStart(4, '0');
await live('long', 7712, async (w) => {
  const A = await w.browser(), a = await A.window(), { check } = w; await a.ready();
  const all = `document.querySelectorAll('#list .item')`, full = `[...${all}]`, size = () => a.js(`+${all}[0].getAttribute('aria-setsize')||${all}.length`);
  /** Whether every item says which file of how many it is, and they come in that order. */
  const numbered = () => a.js(`(()=>{const ids=order(),l=${full}.map((e)=>[+e.getAttribute('aria-posinset'),e]);return l.every(([n,e],i)=>ids[n-1]===e.dataset.id&&e.getAttribute('role')==='option'&&+e.getAttribute('aria-setsize')===ids.length&&(!i||l[i-1][0]<n))})()`);
  const picked = () => a.js(`[...S.picked].map((id)=>cur(S.files.get(id)).name)`), key = async (k, m) => { await a.key(k, m); await sleep(120); };
  /** Whether everything that somebody can see is drawn, and the picked one is in sight. */
  const seen = () => a.js(`(()=>{const b=$('#scroll').getBoundingClientRect(),l=[...${all}].filter((e)=>{const r=e.getBoundingClientRect();return r.bottom>b.top&&r.top<b.bottom});return l.length>3&&l.every((e)=>e.querySelector('.thumb')&&e.querySelector('.name').textContent.includes(cur(S.files.get(e.dataset.id)).name))})()`);
  const inSight = (name) => a.js(`(()=>{const e=items.get([...S.files.values()].find((f)=>cur(f).name==='${name}').id);if(!e)return false;const b=$('#scroll').getBoundingClientRect(),r=e.getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1&&!!e.firstChild})()`);
  await a.js(`{const d=add('folder','Aside',undefined,0);for(let i=0;i<${N};i++)add('text','note '+String(i).padStart(4,'0')+'.txt',real.withText('number '+i),10);render()}`); await a.safe(600000);
  await sleep(500);
  check('every file has its place', await size() === N + 1 && await a.js(`(()=>{const p=list.getBoundingClientRect(),r=${all}[0].getBoundingClientRect(),c=getComputedStyle(list).gridTemplateColumns.split(' ').length;return Math.abs(p.height-(Math.ceil(${N + 1}/c)*(r.height+8)-8))<2})()`)); const few = await a.js(`${full}.length`); check('and only some are drawn', few > 10 && few < 200, few); check('those in sight are', await seen());
  check('each says which one of how many it is', await numbered());
  // Where a screen reader is, there is an item with a name, also when it was far away a moment before.
  const heard = async () => { const { result } = await a.c('Runtime.evaluate', { expression: `document.getElementById(list.getAttribute('aria-activedescendant'))` }); if (!result.objectId) return null;
    const node = (await a.c('Accessibility.queryAXTree', { objectId: result.objectId })).nodes.find((x) => x.role?.value === 'option'); return [node?.name?.value, await a.js(`+document.getElementById(list.getAttribute('aria-activedescendant')).getAttribute('aria-posinset')`)]; };

  // What is drawn and what isn't are equally high in both layouts, so nothing moves while somebody scrolls.
  for (const layout of ['pictures', 'list']) {
    await a.js(`S.layout='${layout}';render()`); await sleep(500);
    const high = await a.js(`[...new Set([...${all}].map((e)=>Math.round(e.getBoundingClientRect().height)))]`), own = await a.js(`(()=>{const e=${full}[3];e.style.contain='none';${layout === 'pictures' ? "e.style.height='auto';" : ''}const n=Math.round(e.getBoundingClientRect().height);e.style.contain=e.style.height='';return n})()`);
    check(`${layout}: all are equally high, and as high as what is in them`, high.length === 1 && high[0] === own, [high, own]);
    const tall = await a.js(`$('#scroll').scrollHeight`), at = await a.pos('#scroll'); let jumps = 0, blank = 0, tops = [];
    for (let i = 0; i < 40; i++) { await a.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: 700 }); await sleep(40); const [t, h] = await a.js(`[$('#scroll').scrollTop,$('#scroll').scrollHeight]`); if (h !== tall || t < (tops.at(-1) || 0)) jumps++; tops.push(t); if (!(await seen())) blank++; }
    check(`${layout}: it doesn’t jump while scrolling`, !jumps && tops.at(-1) > 15000, tops); check(`${layout}: nothing in sight is empty`, !blank, blank);
    check(`${layout}: what is far away is let go`, await a.js(`${full}.length`) < 200); check(`${layout}: and each still says which one it is`, await numbered());
    await a.js(`$('#scroll').scrollTop=0`); await sleep(200);
  }
  await a.js(`S.layout='pictures';render()`); await sleep(400);

  await a.click(a.item('note 0001.txt')); check('a click picks one', (await picked()).join() === 'note 0001.txt');
  await key('ArrowRight'); check('an arrow goes on', (await picked()).join() === 'note 0002.txt');
  await key('End'); check('End goes to the last', (await picked()).join() === `note ${two(N - 1)}.txt` && await inSight(`note ${two(N - 1)}.txt`), await picked()); { const h = await heard(); check('a screen reader hears it', h?.[0]?.includes(`note ${two(N - 1)}.txt`) && h[1] === N + 1, h); }
  await a.js(`$('#scroll').scrollTop=0`); await sleep(200); { const h = await heard(); check('also after somebody scrolls away from it', h?.[0]?.includes(`note ${two(N - 1)}.txt`) && h[1] === N + 1 && await numbered(), h); }
  await key('ArrowUp'); check('and the arrows from there', (await picked()).length === 1 && await seen());
  await key('Home'); check('Home to the first', (await picked()).join() === 'Aside' && await inSight('Aside'), await picked());
  for (const c of 'note 21') await a.key(c === ' ' ? ' ' : c); await sleep(200);
  check('typing a name goes to it', (await picked())[0]?.startsWith('note ') , await picked());
  await sleep(1000); for (let i = 0; i < 40; i++) await a.key('ArrowDown'); await sleep(200); check('forty rows further it is in sight', await inSight((await picked())[0]) && await seen(), await picked());
  // From one at the top to one far below.
  await key('Home'); await sleep(300); await a.click(a.item('note 0003.txt')); check('one at the top is picked', (await picked()).join() === 'note 0003.txt', await picked()); await a.js(`$('#scroll').scrollTop=60000`); await sleep(300);
  const far = await a.js(`(()=>{const b=$('#scroll').getBoundingClientRect();return ${full}.find((e)=>e.getBoundingClientRect().top>b.top+20).querySelector('.name').textContent})()`), p = await a.pos(a.item(far));
  await a.mouse('mousePressed', ...p, { modifiers: 8 }); await a.mouse('mouseReleased', ...p, { modifiers: 8 }); await sleep(200);
  const n = +far.slice(5, 9); check('Shift and a click pick everything in between', (await picked()).length === n - 2, [far, (await picked()).length]);
  await a.key('a', 2); await sleep(300); check('and Ctrl+A all of them', (await picked()).length === N + 1); await a.js(`$('#scroll').scrollTop=20000`); await sleep(200); check('also those that weren’t drawn say so', await seen() && await a.js(`${full}.every((e)=>e.getAttribute('aria-selected')==='true')`));
  await a.key('Escape');

  // Something is drawn by a change from elsewhere while somebody is in the middle of the list.
  await a.js(`$('#scroll').scrollTop=30000`); await sleep(300); await a.js(`{const f=[...S.files.values()].find((f)=>cur(f).name==='note 2900.txt');change([[f,{name:'note 0000 first.txt'}]],'renamed');render()}`); await sleep(700);
  check('a change far away moves nothing', await a.js(`$('#scroll').scrollTop`) === 30000 && await seen()); 
  // The name is changed where it stands, also when it was out of sight a moment before.
  // A file is opened from the middle, and the list stands where it was.
  const at = await a.js(`(()=>{const b=$('#scroll').getBoundingClientRect();return ${full}.find((e)=>e.getBoundingClientRect().top>b.top+20).querySelector('.name').textContent})()`);
  const isOpen = (name) => a.js(`document.querySelector('dialog.viewer h1')?.textContent===${JSON.stringify(name)}`), still = () => w.until('nothing moves any more', () => a.js(`!list.getAnimations({subtree:true}).some((x)=>x.playState==='running')`));
  await still(); await a.click(a.item(at), { times: 2 }); check('a file opens from the middle', await isOpen(at)); await a.key('Escape'); await sleep(600);
  check('and the list stands where it was', await a.js(`$('#scroll').scrollTop`) === 30000 && await inSight(at) && await seen());
  // Between the two presses a change comes in that moves all files by one.
  { await still(); const p = await a.pos(a.item(at)), press = async (n) => { await a.mouse('mousePressed', ...p, { clickCount: n }); await a.mouse('mouseReleased', ...p, { clickCount: n }); }; await a.mouse('mouseMoved', ...p, { button: 'none' }); await press(1);
    await a.js(`{const f=[...S.files.values()].find((f)=>cur(f).name==='note 2901.txt');change([[f,{name:'note 0000 second.txt'}]],'renamed');render()}`); await press(2); await sleep(300);
    check('and also when the files move between the two presses', await isOpen(at), await a.js(`document.querySelector('dialog.viewer h1')?.textContent`)); await a.key('Escape'); await sleep(600); }
  await a.js(`$('#scroll').scrollTop=0`); await sleep(200); await key('End'); await a.key('F2'); await sleep(200); await a.c('Input.insertText', { text: 'zz last' }); await a.key('Enter'); await sleep(500); check('F2 works on the last', (await a.js(`[...S.files.values()].some((f)=>cur(f).name.startsWith('zz last'))`)), await a.js(`[cur(S.files.get(S.last)).name,S.picked.size,document.activeElement.outerHTML.slice(0,200),[...document.querySelectorAll('dialog[open]')].map((d)=>d.className),S.query]`));
  // Dragging: some are carried into the folder at the top.
  await a.js(`$('#scroll').scrollTop=0`); await sleep(300); await a.click(a.item('note 0004.txt')); await a.drag(a.item('note 0004.txt'), a.item('Aside')); await sleep(600);
  check('dragging moves one into a folder', await a.js(`(()=>{const f=[...S.files.values()].find((f)=>cur(f).name==='note 0004.txt');return cur(f).parent&&cur(S.files.get(cur(f).parent)).name})()`) === 'Aside'); check('and its place closes', await size() === N && await seen());
  // Going into a folder further down and back again. A folder that somebody comes to in another way begins at its top.
  { await a.js(`for(let i=0;i<60;i++)add('folder','zz '+String(i).padStart(2,'0'),undefined,0);render()`); await sleep(600); await still();
    const top = await a.js(`(()=>{itemOf([...S.files.values()].find((f)=>cur(f).name==='zz 50').id).scrollIntoView({block:'center'});return $('#scroll').scrollTop})()`); await sleep(300); await a.click(a.item('zz 50'), { times: 2 }); await sleep(400);
    check('it goes into the folder', top > 300 && await a.js(`cur(S.files.get(S.folder)).name==='zz 50'&&$('#scroll').scrollTop===0`), top); await a.key('Backspace'); await sleep(400);
    check('and back to where it was', await a.js(`S.folder===null&&$('#scroll').scrollTop`) === top && await inSight('zz 50') && await seen(), top); await a.js(`go('recent')`); await sleep(300); await a.js(`go('files')`); await sleep(300); check('but not from elsewhere', await a.js(`$('#scroll').scrollTop`) === 0); }
  await a.js(`search.focus()`); await a.type('note 12'); await sleep(600); check('a search shows its matches', await size() >= 100 && await seen()); await a.key('Escape'); await sleep(400); check('and everything is back after it', await size() === N + 60 && await seen());
  // Small pictures are only made where somebody stops, not for all that flies past.
  await a.js(`(async()=>{const c=new OffscreenCanvas(640,480),x=c.getContext('2d'),d=add('folder','Shots',undefined,0);go('files',d.id);for(let i=0;i<600;i++){x.fillStyle='hsl('+i+' 60% 50%)';x.fillRect(0,0,640,480);add('image','shot '+String(i).padStart(3,'0')+'.jpg',real.withFile(new File([await c.convertToBlob({type:'image/jpeg'})],'x.jpg',{type:'image/jpeg'})),9000)}render();return 1})()`);
  const small = () => a.js(`[...S.files.values()].filter((f)=>f.type==='image'&&cur(f).body.thumb).length`), there = () => a.js(`(()=>{const b=$('#scroll').getBoundingClientRect(),l=${full}.map((e)=>e.firstChild).filter((e)=>{const r=e.getBoundingClientRect();return r.bottom>b.top+2&&r.top<b.bottom-2});return l.length>5&&l.every((e)=>e.querySelector('img')?.naturalWidth)})()`);
  await w.until('the pictures in sight are there', there); { const before = await small(), p = await a.pos('#scroll'); for (let i = 0; i < 60; i++) { a.c('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p[0], y: p[1], deltaX: 0, deltaY: 900 }); await sleep(16); }
    await w.until('also where it stops', there); const n = await small() - before; check('and few of those that flew past', n < 200, n); }
  await a.js(`go('files')`); await sleep(500);
  // A wider or narrower window puts others beside each other.
  for (const width of [900, 1500, 1280]) { await a.c('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(400);
    check(`${width} wide: no two in one place, and none sticks out`, await a.js(`(()=>{const p=list.getBoundingClientRect(),l=${full}.map((e)=>e.getBoundingClientRect());return new Set(l.map((r)=>Math.round(r.left)+' '+Math.round(r.top))).size===l.length&&l.every((r)=>r.right<=p.right+1&&r.left>=p.left-1)&&Math.max(...l.map((r)=>r.right))>p.right-2})()`) && await seen() && await numbered()); }
  await a.shot('long');
});
