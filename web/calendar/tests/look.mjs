// Pictures of everything, to look at. SHOTS=folder node web/calendar/tests/look.mjs
import { live, calendar, sleep } from './live.mjs';

await live('look', 7901, async (w) => {
  const p = await w.window(), t = calendar(p);
  await p.js('page.shown'); await sleep(400);
  for (const dark of [false, true]) {
    await p.dark(dark); const d = dark ? '-dark' : '';
    for (const m of ['week', 'month', 'day', 'list']) { await p.js(`${t.A}.setMode('${m}')`); await sleep(350); await p.shot(`${m}${d}`); }
  }
  await p.dark(false); await p.js(`${t.A}.setMode('week')`); await sleep(300);
  await t.scroll(600); await p.click(t.ev('Talk with the bank')); await sleep(250); await p.shot('card'); await p.key('e'); await sleep(300); await p.shot('form'); await p.key('Escape'); await sleep(250);
  await p.click('.alcal-new'); await p.type('Lunch with Ana every friday 12:30 to 14:00 at Café Nord'); await sleep(200); await p.shot('quick'); await p.key('Escape');
  await p.key('/'); await p.type('bak'); await sleep(300); await p.shot('search'); await p.key('Escape'); await sleep(250);
  await p.js(`${t.A}.settings()`); await sleep(300); await p.shot('settings'); await p.key('Escape');
  await p.size(390, 780, true); await sleep(400);
  for (const m of ['week', 'month', 'day', 'list']) { await p.js(`${t.A}.setMode('${m}')`); await sleep(350); await p.shot(`phone-${m}`); }
  await p.js(`${t.A}.setMode('day')`); await sleep(300); await p.click('.alcal-new'); await p.type('Dinner tomorrow at 8'); await sleep(200); await p.shot('phone-quick'); await t.button('More'); await sleep(300); await p.shot('phone-form');
  await p.js(`${t.A}.closeForm();${t.A}.sideShow(true)`); await sleep(300); await p.shot('phone-side');
});
