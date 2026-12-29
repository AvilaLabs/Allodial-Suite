// How adding a device looks on a phone and on a laptop, light and dark, with the new device being either of the two. SHOTS keeps the pictures.
import { live, sleep } from './live.mjs';
import { signing } from './signing.mjs';
await live('device-look', 7465, async (w) => {
  const { lit, eyes, window, is, press, shown, see, choose, opened, own, begin, add, letters } = signing(w);
  const SIZES = { phone: [393, 852, 2, true], small: [360, 600, 2, true], laptop: [1366, 768, 1, false], low: [1024, 560, 1, false] };
  /** Everything a person needs has to be there without looking for it. A box may be scrolled, but the code is whole and nothing sticks out to the side. */
  const look = async (p, name, sizes) => {
    for (const size of sizes) for (const mode of ['light', 'dark']) {
      const [width, height, deviceScaleFactor, mobile] = SIZES[size];
      await p.c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile }); await p.c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] }); await sleep(350);
      const bad = await p.js(`(()=>{const d=$('dialog.device-box')||$('dialog.box')||$('dialog.start'),out=[],W=innerWidth,H=innerHeight;
        for(const e of d.querySelectorAll('h1,h2,p,button,input,.device-code,.device-eye,.device-letters')){const r=e.getBoundingClientRect();if(r.width&&(r.left<0||r.right>W+0.5))out.push('aside '+e.textContent.slice(0,30));if(e.scrollWidth>e.clientWidth+1&&e.clientWidth&&!e.matches('input,.device-eye'))out.push('cut '+e.textContent.slice(0,30))}
        for(const e of d.querySelectorAll('.device-code,.device-letters,.actions button')){const r=e.getBoundingClientRect();if(r.top<0||r.bottom>H+0.5)out.push('below '+(e.textContent.slice(0,30)||e.className)+' '+Math.round(r.top)+' '+Math.round(r.bottom))}
        const b=d.matches('.start')&&d.querySelector('.brand')?.getBoundingClientRect(),c=d.querySelector('.card')?.firstChild&&Math.min(...[...d.querySelector('.card').children].map(x=>x.getBoundingClientRect().top));if(b&&c<b.bottom)out.push('under the name '+Math.round(c));
        const q=d.querySelector('.device-code');if(q&&getComputedStyle(q).backgroundColor!=='rgb(255, 255, 255)')out.push('the code isn’t on white');return out})()`);
      w.check(`${name}, ${size}, ${mode}`, !bad.length, bad); await p.shot(`look-${name}-${size}-${mode}`);
      // The code is read from a picture of the whole screen, as it is and then smaller and turned.
      if (await p.js(`!!document.querySelector('dialog .device-code')`)) {
        const { data } = await p.c('Page.captureScreenshot', { format: 'png' }), want = await shown(p);
        const got = await p.js(`new Promise((ok,no)=>{const i=new Image();i.onerror=()=>no(new Error('no picture'));i.onload=()=>ok([readFrom(i),readFrom(i,Math.round(i.width*.8),Math.round(i.height*.8),.15)]);i.src='data:image/png;base64,${data}'})`);
        w.check(`${name}, ${size}, ${mode}: the code can be read from the screen`, want?.length >= 34 && got.every((g) => g?.join() === want.join()), [want?.length, got.map((g) => g?.length)]);
      }
    }
  };
  const A = await w.browser(), a = await window(A); await own(a);
  // the new one is a phone, and then a laptop
  for (const [kind, fresh, old] of [['phone', ['phone', 'small'], ['laptop', 'low']], ['laptop', ['laptop', 'low'], ['phone', 'small']]]) {
    const B = await w.browser(), b = await window(B), at = `new-${kind}`;
    await is(b, 'Your files, and only yours'); await press(b, 'I have an'); await is(b, 'Where is your key?'); await look(b, `${at}-0-where`, fresh);
    await begin(b); await look(b, `${at}-1-shows`, fresh);
    await add(a, null); await w.until('it asks', () => a.js(`!!$('dialog.device-box .secret')`)); await look(a, `${at}-old-0-password`, old); await press(a, 'Cancel'); await add(a); await look(a, `${at}-old-1-reads`, old);
    await see(a, await shown(b)); await is(a, 'Do both show the same letters?'); await look(a, `${at}-old-2-same`, old); await press(a, 'Yes, the same'); await is(a, 'Show this to the new device'); await look(a, `${at}-old-3-shows`, old);
    await press(b, 'Read its code'); await is(b, 'Read the code on the other one'); await look(b, `${at}-2-reads`, fresh); await see(b, await shown(a)); await is(b, 'Do both show the same letters?'); await look(b, `${at}-3-same`, fresh);
    await press(b, 'Yes, the same'); await is(b, 'Choose a password'); await look(b, `${at}-4-password`, fresh); await choose(b); await w.until('it is open', opened(b));
    await w.until('there is nothing from the other one, and it says why', () => b.js(`/nothing from there is here/.test($('dialog.box')?.textContent)`)); await look(b, `${at}-5-nothing`, fresh); await press(b, 'Continue'); await press(a, 'Done');
  }
  // without a camera
  const N = await w.browser(), n = await window(N, false); await is(n, 'Your files, and only yours'); await press(n, 'I have an'); await press(n, 'Sign in with another device'); await is(n, 'The camera can’t be used'); await look(n, 'none-new', ['phone', 'laptop']);
  await press(n, 'Type my words'); await is(n, 'Type your words');
  await eyes(a, false); await add(a, null); await is(a, 'The camera can’t be used'); await look(a, 'none-old', ['phone', 'laptop']); await press(a, 'Close');
  // there is one, and it isn't allowed
  await eyes(n); await press(n, 'Back'); await begin(n); await n.js(`filmed.refuse='NotAllowedError'`); await press(n, 'Read its code'); await is(n, 'The camera can’t be used'); w.check('no camera is on', await lit(n) === 0);
  await look(n, 'refused-new', ['phone']); await press(n, 'Try again'); await is(n, 'Show this to your other device');
});
