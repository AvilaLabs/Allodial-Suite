// The two workers of Mail, as functions of the page. One holds the connections, and one reads what came.
'use strict';

Mail.trouble = (why, kind = 'broken', at) => Object.assign(new Error(why), { kind, at });

Mail.workers = (make = (name) => new Worker(`mail/${name}`)) => {
  const hears = new Set();
  let module = null, know, n = 0, line = null, reader = null;
  let known = new Promise((r) => (know = r));
  const wire = (w, more) => {
    const wait = new Map();
    w.addEventListener('message', ({ data: m }) => {
      if (m.n == null) return more(m);
      const q = wait.get(m.n);
      wait.delete(m.n);
      if (m.at) console.warn(m.at);
      if (q) { if ('why' in m) q[1](Mail.trouble(m.why, m.kind, m.at)); else q[0](m.ok); }
    });
    w.addEventListener('error', (e) => { e.preventDefault?.(); more({ broken: 'A part of Mail couldn’t start.' }); });
    return {
      w, wait,
      ask: (what, m = {}, give = []) => new Promise((ok, no) => { wait.set(++n, [ok, no]); w.postMessage({ n, ask: what, ...m }, give); }),
      stop(why) { w.terminate(); for (const [, no] of wait.values()) no(why); wait.clear(); },
    };
  };
  const startLine = () => { line ??= wire(make('line.js'), (m) => { if (m.module) { module = m.module; know(module); } else if (m.broken) { api.broken = m.broken; know(null); } else for (const f of hears) f(m); }); return line; };
  async function startReader() {
    startLine();
    await known;
    if (!module) throw Mail.trouble(api.broken);
    if (!reader) { reader = wire(make('reader.js'), () => {}); reader.w.postMessage({ module }); }
    return reader;
  }
  const api = {
    broken: null,
    /** Asks the provider for something. `docs/MAIL.md` has the list. */
    line: (what, m, give) => (api.broken ? Promise.reject(Mail.trouble(api.broken)) : startLine().ask(what, m, give)),
    /** Reads mails. If one takes too long, the worker is stopped and the next question gets a new one. */
    async read(what, m, ms = 15e3) {
      const r = await startReader();
      let t;
      try { return await Promise.race([r.ask(what, m), new Promise((_, no) => { t = setTimeout(() => no(Mail.trouble('This mail takes too long to read.', 'no')), ms); })]); } catch (e) { if ((/too long/.test(e.message) || e.kind === 'broken') && reader === r) { reader = null; r.stop(Mail.trouble('Reading was stopped.', 'again')); } throw e; } finally { clearTimeout(t); }
    },
    on: (f) => { hears.add(f); return () => hears.delete(f); },
    stop() { const e = Mail.trouble('Mail was closed.', 'cut'); line?.stop(e); reader?.stop(e); line = reader = module = null; known = new Promise((r) => (know = r)); },
  };
  return api;
};
