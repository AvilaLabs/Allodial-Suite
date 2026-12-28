// The grid of programs with its favourites, the grid for adding, and the menus above an open file.
import { live, sleep } from './live.mjs';

await live('menus', 7438, async (w) => {
  const A = await w.browser(), a = await A.window(); await a.ready();
  const size = (width, height = 900) => a.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const own = () => a.js(`[...document.querySelectorAll('.own button')].map(b=>b.textContent).join()`);
  await size(1440);
  w.check('only the favorites are at the side', (await own()) === 'Docs,Sheets,Slides,Photos,Mail,Calendar', await own());
  await a.click('#top .apps'); await sleep(250); await a.shot('menu-apps');
  w.check('all programs are in the grid', (await a.js(`document.querySelectorAll('.programs [data-own]').length===OWN.length`)));
  await a.click('.programs .round'); await sleep(250); await a.shot('menu-edit');
  await a.click('[data-own=note]'); await sleep(300); await a.click('[data-own=mail]'); await sleep(300);
  w.check('one is added and one taken out', (await own()) === 'Docs,Sheets,Slides,Photos,Calendar,Notes', await own());
  await a.drag('[data-own=note]', '[data-own=doc]'); await sleep(400);
  w.check('one is dragged to the front', (await own()).startsWith('Notes,Docs'), await own());
  await a.shot('menu-moved');
  await a.key('Escape'); await sleep(150);
  w.check('Escape closes the grid', await a.js(`!document.querySelector('.popup')`));
  await a.safe(); await a.load(); await a.ready();
  await w.until('the favorites are still there', async () => (await own()).startsWith('Notes,Docs'));

  await a.click('aside .add'); await sleep(250); await a.shot('menu-add');
  await a.click('[data-new=doc]'); await w.until('the document has the cursor', () => a.js(`!!document.activeElement?.closest?.('.docs-edit')`));
  await sleep(300); await a.shot('menu-doc');
  // The programs can be reached from an open file, and Escape closes only the grid.
  await a.click('.viewbar .apps'); await sleep(250); await a.shot('menu-over');
  await a.key('Escape'); await sleep(200);
  w.check('the file is still open', await a.js(`!!document.querySelector('dialog.viewer[open]')&&!document.querySelector('.popup')`));

  const names = () => a.js(`[...document.querySelectorAll('.menus button')].map(b=>b.dataset.name)`);
  const lines = (n) => a.js(`(()=>{closePopup();const b=document.querySelector('.menus [data-name="${n}"]');b.click();const l=[...document.querySelectorAll('.popup .menu button')].map(x=>[x.querySelector('span:not(.icon)')?.textContent??x.textContent,x.disabled]);return l})()`);
  // Every line of every menu is there for a reason: none is empty, twice there, or does harm when it is chosen.
  const leaves = /^(New (document|spreadsheet|presentation|slides?)$|All of|Make a copy|Move to|Delete$|Download|Print|Rename|History|Bring in|Picture|Writing mode|Present)/;
  for (const [kind, ready] of [['doc', '.docs-edit'], ['sheet', '.als-tools'], ['deck', '.sl-bar']]) {
    if (kind !== 'doc') { await a.js(`document.querySelector('dialog.viewer').leave(true)`); await sleep(400); await a.js(`newFile('${kind}'),1`); await w.until(kind, () => a.js(`!!document.querySelector('${ready}')&&document.querySelectorAll('.menus button').length>3`)); await sleep(300); }
    const all = await names(); console.log(kind, all.join(' '));
    for (const n of all) {
      const l = await lines(n);
      await sleep(180); await a.shot(`menu-${kind}-${n}`);
      w.check(`${kind}, ${n}: there is something in it, and nothing twice`, l.length > 0 && l.every(([t]) => t) && new Set(l.map(([t]) => t)).size === l.length, JSON.stringify(l.map(([t]) => t)));
      for (const [t, off] of l) {
        if (off || leaves.test(t)) continue;
        if (!(await lines(n)).some(([x, o]) => x === t && !o)) continue; // what was chosen before can change what is there
        await a.js(`[...document.querySelectorAll('.popup .menu button')].find(b=>b.querySelector('span:not(.icon)').textContent===${JSON.stringify(t)}).click()`); await sleep(60);
        const back = await a.js(`(()=>{const d=[...document.querySelectorAll('dialog[open]')].filter(x=>!x.matches('.viewer'));d.forEach(x=>x.close());return !!document.querySelector('dialog.viewer[open]')})()`);
        if (!back) { w.check(`${kind}, ${n}, ${t}: the file is still open`, false); return; }
      }
    }
    await a.js(`closePopup()`); await a.shot(`menu-${kind}-after`);
  }

  // The name is changed where it stands.
  await a.click('.viewbar h1'); await a.c('Input.insertText', { text: 'Plans' }); await a.key('Enter'); await sleep(200);
  w.check('the file has its new name', (await a.js(`document.querySelector('.viewbar h1').textContent`)).startsWith('Plans'), await a.js(`document.querySelector('.viewbar h1').textContent`));
  await size(1000); await sleep(200); await a.shot('menu-1000'); await size(390, 800); await sleep(250); await a.click('.viewbar .dots'); await sleep(200); await a.shot('menu-phone');
  w.check('and one button has what can be done with the file', await a.js(`[...document.querySelectorAll('.popup button')].some(b=>b.textContent==='Rename')`)); await a.key('Escape');
  w.check('on a phone the bar fits', await a.js(`document.documentElement.scrollWidth<=390&&document.querySelector('.viewbar').scrollWidth<=390`));
});
