// A presentation on two computers with a real host behind them, and a PowerPoint file.
import { live, sleep } from './live.mjs';
await live('slides', 7428, async (w) => {
  const F = `[...S.files.values()].find((f)=>cur(f).name==='Garden.alslides')`, words = (p) => p.js(`(async()=>{const f=${F};return f?Slides.text(await bytesOf(f,cur(f))):''})()`), shut = (p) => p.js(`document.querySelector('dialog.viewer').leave?.(true)??document.querySelector('dialog.viewer').close()`);
  const A = await w.browser(), a = await A.window(); await a.ready();
  await a.js(`newFile('deck')`); await w.until('a new one opens', () => a.js(`!!document.querySelector('dialog.viewer .program')?.children.length`)); await sleep(500); await a.shot('slides-new'); await shut(a);
  await a.js(`(async()=>{const f=[...S.files.values()].find((f)=>f.type==='deck');const b=await Slides.imports.md(new TextEncoder().encode('# A garden\\n\\n## Why\\n\\n- shade\\n- quiet\\n'),'Garden');change([[f,{name:'Garden.alslides',body:holding(Slides,b),size:b.length}]],'edited');return 1})()`); await a.safe();
  const B = await w.browser(), b = await B.window(); await b.ready(); await w.until('the other computer has it', async () => (await words(b)).includes('shade'));
  // both open: one writes, the other sees it
  for (const p of [a, b]) { await p.js(`view(${F})`); await w.until('it opens', () => p.js(`(document.querySelector('dialog.viewer .program')?.innerText||'').includes('garden')`)); } await sleep(500);
  const edit = (p, from, to) => p.js(`(async()=>{const f=${F},t=new TextDecoder().decode(await bytesOf(f,cur(f)));if(!t.includes('${from}'))return false;const n=new TextEncoder().encode(t.replace('${from}','${to}'));change([[f,{body:holding(Slides,n),size:n.length}]],'edited');return true})()`);
  await shut(b); w.check('changed on one', await edit(b, 'quiet', 'birds')); await w.until('the open one takes it in', async () => (await words(a)).includes('birds') && !(await words(a)).includes('quiet'), 15000); await a.shot('slides-open'); await shut(a);
  w.check('changed on both', (await Promise.all([edit(a, 'shade', 'shadow'), edit(b, 'birds', 'songs')])).every(Boolean)); await w.until('and both changes are in it', async () => { const l = [await words(a), await words(b)]; return l[0] === l[1] && l[0].includes('shadow') && l[0].includes('songs'); });
  w.check('in one file', (await a.names()).length === 1 && (await b.names()).length === 1, await a.names());
  // PowerPoint, there and back
  await a.js(`(async()=>{const f=${F},x=await Slides.exports.pptx(await bytesOf(f,cur(f)),'Garden');await addReal([new File([x],'From work.pptx')])})()`); await w.until('a PowerPoint file is there', async () => (await a.names()).includes('From work.pptx'));
  await a.js(`view([...S.files.values()].find((f)=>cur(f).name==='From work.pptx'))`); await sleep(400); await a.click(a.text('Open in Slides')); await w.until('it opens as a presentation', async () => (await a.js(`[...S.files.values()].some((f)=>cur(f).name==='From work.alslides')`)) && await a.js(`([...document.querySelectorAll('dialog.viewer')].at(-1).innerText||'').includes('garden')`), 15000);
});
