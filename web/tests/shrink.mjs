// Pictures are made smaller in a worker. It has to give what the page gave, and no picture may be lost when there is no worker or it dies.
import { live } from './live.mjs';

await live('shrink', 7809, async (w) => {
  const B = await w.browser("a"), t = await B.window();
  await t.ready();
  // The same pictures go three ways: with the worker refused, with it as it is, and with one that dies after the third.
  await t.js(`(()=>{const Real=Worker;window.how='worker';window.used=0;window.Worker=function(url){
    if(!String(url).endsWith('shrink.js'))return new Real(url);
    if(how==='refused')throw new Error('no');
    const w=new Real(url),say=w.postMessage.bind(w);
    w.postMessage=(m,over)=>{if(how==='dies'&&used>=3){w.terminate();setTimeout(()=>w.onerror?.(new Event('error')));return}used++;say(m,over)};
    return w}})()`);
  await t.js(`(async()=>{
    const paint=async(w,h,type,{noise=false,clear=false}={})=>{const c=new OffscreenCanvas(w,h),g=c.getContext('2d');
      if(noise){const d=g.createImageData(w,h);let s=7;for(let i=0;i<d.data.length;i++){s=(s*1103515245+12345)&0x7fffffff;d.data[i]=i%4===3?255:s>>16&255}g.putImageData(d,0,0)}
      else{g.fillStyle='#2a7';g.fillRect(clear?w/4:0,clear?h/4:0,w/2,h/2);g.fillStyle='#c33';g.fillRect(w/2,h/2,w/2,h/2)}
      return new Uint8Array(await(await c.convertToBlob({type,quality:.9})).arrayBuffer())};
    const jpeg=await paint(2000,1000,'image/jpeg',{noise:true});
    // The same photo, with a mark that says it has to be turned a quarter.
    const turn=[0xff,0xe1,0,34,69,120,105,102,0,0,77,77,0,42,0,0,0,8,0,1,1,18,0,3,0,0,0,1,0,6,0,0,0,0,0,0];
    const gif=Uint8Array.from(atob('R0lGODlhAQABAIAAAP8AAAAAACwAAAAAAQABAAACAkQBADs='),(c)=>c.charCodeAt(0));
    window.pictures={jpeg,turned:new Uint8Array([...jpeg.subarray(0,2),...turn,...jpeg.subarray(2)]),clear:await paint(900,900,'image/png',{clear:true}),plain:await paint(900,900,'image/png'),
      large:await paint(1600,1200,'image/png',{noise:true}),gif,webp:await paint(1800,900,'image/webp'),text:new TextEncoder().encode('not a picture'),cut:jpeg.subarray(0,200)};
    window.all=async(how)=>{window.how=how;window.used=0;const out={};
      for(const[name,bytes]of Object.entries(pictures)){const p=await Notes.convert.shrink(bytes);out[name]=p&&[p.type,p.w,p.h,p.bytes.length]}
      Notes.convert.rest();
      for(const name of ['jpeg','turned','clear','large']){const b=await createImageBitmap(new Blob([pictures[name]])),s=await Photos.looking.shrink(b,b.width,b.height);b.close();out['photo '+name]=['webp '+s.hue,s.w,s.h,s.data.length]}
      return{out,used:window.used}};
  })()`);
  const page = await t.js(`all('refused')`), worker = await t.js(`all('worker')`), dies = await t.js(`all('dies')`);
  w.check('the worker is used', worker.used > 8, worker.used);
  w.check('a refused worker is not', page.used === 0, page.used);
  w.check('one that dies was used first', dies.used >= 3, dies.used);
  console.log(Object.entries(worker.out).map(([n, p]) => `${n}: ${p} and on the page ${page.out[n]}`).join('\n'));
  const same = (a, b) => (!a && !b) || (!!a && !!b && a.slice(0, 3).join() === b.slice(0, 3).join() && Math.abs(a[3] - b[3]) <= b[3] * 0.05);
  for (const [n, p] of Object.entries(page.out)) {
    w.check(`${n} is the same`, same(worker.out[n], p), [worker.out[n], p]);
    w.check(`${n} is there when the worker dies`, same(dies.out[n], p), [dies.out[n], p]);
  }
});
