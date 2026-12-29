// When a page doesn't answer, this says what it is doing. After 3 seconds it asks the page for one more word. If that doesn't come either,
// the browser stops the script and gives its stack. If there is no script to stop, it shows what the processes of the browser were waiting for.
import { readFileSync } from 'node:fs';
import { sleep } from './live.mjs';

/** Watches everything that a test asks of the window `t`, and gives what it finds to `say`. */
export async function watch(t, say) {
  const { B } = t; let busy = false, stopped = null;
  const session = (method, params) => B.raw(method, params, t.session), before = B.heard;
  B.heard = (d) => { before?.(d); if (d.method === 'Debugger.paused' && d.sessionId === t.session) stopped?.(d.params.callFrames); };
  await session('Debugger.enable');
  const renderers = async () => ((await B.raw('SystemInfo.getProcessInfo')).result?.processInfo || []).flatMap((p) => { try {
    const s = readFileSync(`/proc/${p.id}/stat`, 'utf8').split(') ')[1].split(' '); return [{ id: p.id, type: p.type, state: s[0], disk: +s[9], cpu: (+s[11] + +s[12]) * 10 }]; } catch { return []; } });
  async function look() {
    if (busy) return; busy = true;
    try {
      const a = await renderers(), t0 = Date.now(), alive = await Promise.race([session('Runtime.evaluate', { expression: '1' }).then(() => true), sleep(1000)]);
      if (alive) return; // it only waits for something
      const stack = new Promise((ok) => (stopped = ok)); session('Debugger.pause');
      const frames = await Promise.race([stack, sleep(2000)]);
      if (frames) { say(`it is in ${frames.slice(0, 12).map((f) => `${f.functionName || '(no name)'} ${f.url.split('/').slice(-2).join('/')}:${f.location.lineNumber + 1}`).join(' < ')}`); await session('Debugger.resume'); }
      const b = await renderers(), s = (Date.now() - t0) / 1000;
      say(`${frames ? 'and' : 'no script could be stopped, and'} in ${s.toFixed(1)} s: ${b.map((p) => { const q = a.find((x) => x.id === p.id); return q && `${p.type} ${p.state} ${p.cpu - q.cpu} ms of processor, ${p.disk - q.disk} pages from the disk`; }).filter(Boolean).join('; ')}`);
    } finally { stopped = null; busy = false; }
  }
  B.late = (of) => { if (of === t.session) look().catch((e) => say(`and it can’t be asked: ${e.message}`)); };
}
