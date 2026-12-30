// The end of a plan goes into the calendar as one event, and moves there when the plan is renewed.
import { live, sleep } from './live.mjs';
await live('plan-note', 7492, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  const events = () => a.js(`(async()=>{const f=[...S.files.values()].filter((x)=>x.type==='calendar'&&!cur(x).gone);if(f.length!==1)return f.length;const d=Calendar.readFile(await bytesOf(f[0],cur(f[0])));return JSON.stringify([...d.events.values()].map((e)=>[e.title,Calendar.shown(e,null).day,Math.round((Calendar.shown(e,null).from-Date.now()/6e4)/1440),e.remind,[...d.cals.keys()].includes(e.cal)]))})()`);
  await a.js(`Servers.noted(90)`); await a.safe();
  const one = await events(); w.check('it is there, with a reminder a week before', /^\[\["Your plan at Avila Labs ends",true,(89|90),\[10080\],true\]\]$/.test(one), one);
  await a.js(`Servers.noted(455)`); await a.safe();
  const two = await events(); w.check('it moves, and there is still only one', /^\[\["Your plan at Avila Labs ends",true,(454|455),\[10080\],true\]\]$/.test(two), two);
  await a.js(`go('files')`); await sleep(300); w.check('the calendar is an ordinary file', (await a.names()).some((n) => /^Calendar/.test(n)), await a.names()); await a.shot('plan-note');
});
