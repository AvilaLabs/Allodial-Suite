// Opening, scrolling, zooming, marking text, searching and links, with real keys and a real mouse.
import { live, sleep } from './live.mjs';

live('open', 8101, async (w) => {
  const p = await w.window('pdf/'); await w.until('it opens', () => p.js('globalThis.page && page.app.ready_')); await w.until('the page is drawn', () => p.js("!!document.querySelector('.alp-sheet.drawn')")); await p.shot('open');
}).catch(console.error);
