// The engine of Allodial PDF in a worker of its own. It can't connect to anything, and it only knows the one file it was given.
'use strict';

importScripts('base.js', 'names.js', 'parse.js', 'write.js', 'filters.js', 'color.js', 'jpeg.js', 'jpegwrite.js', 'jbig2.js', 'glyphs.js', 'fonts.js', 'content.js', 'pictures.js', 'draw.js', 'text.js', 'looks.js', 'engine.js', 'edit.js', 'fields.js', 'marks.js', 'pages.js', 'blackout.js', 'hidden.js');

let own = null, bad = null;
const jobs = new Map(), queue = [];
let busy = false;
const FIRST = { render: 0, one: 0, small: 2, text: 1, reading: 3, work: 0 };
/** One at a time. What can be seen comes first, and the newest wish before older ones. */
async function next() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    let i = 0;
    for (let k = 1; k < queue.length; k++) if (FIRST[queue[k].what] < FIRST[queue[i].what]) i = k;
    const { n, what, args } = queue.splice(i, 1)[0], stop = jobs.get(n);
    if (!stop.now) try {
      if (bad) throw bad;
      const out = await own[what](args, stop);
      postMessage({ n, out }, out?.picture ? [out.picture] : []);
    } catch (e) { postMessage({ n, why: e.message, kind: e.kind, stopped: e instanceof Pdf.Stopped }); } else postMessage({ n, why: 'stopped', stopped: true });
    jobs.delete(n);
  }
  busy = false;
}
onmessage = ({ data: d }) => {
  if (d.open) { try { own = new Pdf.Engine(d.open); } catch (e) { bad = e; } } else if (d.stop) { const s = jobs.get(d.stop); if (s) s.now = true; } else if (d.update) { try { own?.update(d.update, d.trailer, d.ink); } catch (e) { bad = e; } } else { jobs.set(d.n, { now: false }); queue.push(d); next(); }
};
