// The real files. When the page comes from a host, the worker beside it holds the engine, and this carries
// things between the two. Opened as a file from a folder, the page shows made-up files and none of this runs.
'use strict';

const real = /^(http|allodial:)/.test(location.protocol) ? makeReal() : null;

function makeReal() {
  const KINDS = {
    image: { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml' },
    video: { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', opus: 'audio/ogg' },
    pdf: { pdf: 'application/pdf' },
  };
  const WORDS = /^(txt|md|csv|tsv|json|xml|log|ini|toml|ya?ml|js|ts|css|html?|rs|py|sh|c|h|cpp|java|go|tex|srt|conf)$/;
  const typeOf = (name) => { const e = extension(name); return programFor(name) || (WORDS.test(e) ? 'text' : Object.keys(KINDS).find((k) => KINDS[k][e]) || 'zip'); };
  const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

  // ---- what is inside a file ------------------------------------------------------------------------------

  // Each content is there once, whatever versions and files have it. It is fetched when somebody looks at it.
  const bodies = new Map();
  let count = 0;
  const body = (more) => ({ n: ++count, ...more });
  const withText = (text) => body({ text, blob: new Blob([text]) });
  const withFile = (file) => body({ blob: file, size: file.size });
  function known(file, version, size, hash) {
    let b = bodies.get(hash);
    if (!b) bodies.set(hash, (b = body({ size })));
    b.from = [file, version];
    b.hash = hash;
    if (size === 0) b.blob = new Blob([]);
    return b;
  }

  // What was opened or saved stays here, so that nobody has to fetch it again. A program that saves every few seconds would fill the
  // memory with that, so the oldest versions go again when it is much. The host has them.
  const MUCH = 32e6, SOON = 60e3, old = new Map();
  function outdated(b) { if (b?.blob && b.from && !old.has(b)) old.set(b, performance.now()); }
  function letOld(files) {
    let n = 0;
    for (const b of old.keys()) n += b.blob?.size || 0;
    if (n < MUCH) return;
    const now = new Set([...files.values()].map((f) => f.v[f.v.length - 1]?.body));
    for (const [b, since] of old) {
      if (n < MUCH || performance.now() - since < SOON) break;
      n -= b.blob?.size || 0;
      old.delete(b);
      if (now.has(b)) continue;
      if (b.url) URL.revokeObjectURL(b.url);
      b.blob = b.url = b.text = null;
    }
  }

  const asked = new Map();
  let next = 0;
  function blobOf(b, progress) {
    if (b.blob) return Promise.resolve(b.blob);
    if (!b.coming) {
      b.coming = new Promise((ok, no) => {
        asked.set(++next, { ok, no, progress: (p) => b.watching?.(p) });
        port.postMessage({ get: next, file: b.from[0], version: b.from[1] });
      }).finally(() => { b.coming = b.watching = null; });
    }
    b.watching = progress;
    return b.coming;
  }

  /** Everything the page needs to show a file as a whole. */
  async function open(f, v, progress) {
    const b = v.body, blob = (b.blob = await blobOf(b, progress));
    if (f.type === 'text') b.text ??= await blob.text();
    else if (ours(f)) return b;
    else b.url ??= URL.createObjectURL(new Blob([blob], { type: KINDS[f.type]?.[extension(v.name)] || 'application/octet-stream' }));
    return b;
  }
  const isOpen = (f, b) => (f.type === 'text' ? b.text != null : ours(f) ? !!b.blob : !KINDS[f.type] || b.url);

  function give(blob, name) {
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60e3);
  }
  const save = async (f, v) => give(await blobOf(v.body), v.name);

  // The small pictures are made when they come into sight, a few at a time, and those on the screen first. Nothing is made for what only flies past.
  const FEW = 6, sight = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) isIntersecting ? inSight.add(target) : inSight.delete(target);
    makeSmall();
  }, { rootMargin: '200px', scrollMargin: '200px' }), inSight = new Set();
  let far = 0, wait = 0, making = 0, tops = new WeakMap();
  addEventListener('scroll', ({ target: e }) => { if (e.scrollTop == null) return; far += Math.abs(e.scrollTop - (tops.get(e) ?? e.scrollTop)); tops.set(e, e.scrollTop); }, { capture: true, passive: true });
  function makeSmall() {
    if (wait || !inSight.size || making >= FEW) return;
    const was = far;
    wait = setTimeout(() => {
      wait = 0;
      if (far - was > innerHeight / 3) return makeSmall();
      const now = [...inSight].map((el) => [el, el.getBoundingClientRect()]).sort(([, a], [, b]) => outside(a) - outside(b) || a.top - b.top || a.left - b.left);
      for (const [el] of now.slice(0, FEW - making)) { inSight.delete(el); sight.unobserve(el); making++; small(el).finally(() => { making--; makeSmall(); }); }
    }, making ? 0 : 50);
  }
  const outside = (r) => (r.bottom < 0 || r.top > innerHeight ? 1 : 0);
  const waiting = new WeakMap();
  const canBeSmall = (f, b) => (f.type === 'image' && b.size < 40e6) || (f.type === 'text' && b.size < 1e6) || (ours(f) && b.size < 2e7);
  function later(el, f, v) {
    if (!canBeSmall(f, v.body)) return el;
    waiting.set(el, [f, v]);
    sight.observe(el);
    return el;
  }
  async function small(el) {
    const [f, v] = waiting.get(el), b = v.body;
    try {
      b.making ??= f.type === 'text' ? open(f, v) : ours(f) ? glance(f, v) : picture(f, v);
      await b.making;
      const now = thumb(f, v);
      el.replaceWith(now);
      if (!still()) now.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    } catch (e) {
      b.making = null;
      if (e.later) setTimeout(() => el.isConnected && sight.observe(el), 5000);
    }
  }
  async function glance(f, v) {
    const [bytes, P] = await Promise.all([bytesOf(f, v), loaded(f.type)]);
    try { Object.assign(v.body, P.preview(bytes)); } catch { v.body.title = ''; v.body.broken = true; }
  }
  const THUMBS = 1000, thumbs = [];
  async function picture(f, v) {
    const b = v.body, blob = b.blob || (await b.coming), type = /\.jpe?g$/i.test(v.name) ? 'image/jpeg' : 'image/webp'; // WebP takes several times as long to write, but it can be transparent, and a JPEG never is
    try {
      b.thumb = URL.createObjectURL(await new Promise((ok, no) => {
        asked.set(++next, { ok, no });
        port.postMessage({ small: next, file: b.from?.[0], version: b.from?.[1], blob, type });
      }));
      thumbs.push(b);
      if (thumbs.length > THUMBS) { const o = thumbs.shift(); URL.revokeObjectURL(o.thumb); o.thumb = o.making = null; } // it is made again when somebody comes back to it
    } catch (e) {
      if (e.later) throw e;
      b.thumb = (await open(f, v)).url; // drawings, and what this browser can't scale
    }
  }

  // ---- what the engine says ---------------------------------------------------------------------------------

  let port = null, onview = () => {}, onstate = () => {}, onsync = () => {};
  function hear({ data: m }) {
    if (m.view) { heard(m.view); onview(m.view); }
    else if (m.state) onstate(m.state);
    else if (m.moving) onsync([m.moving], m.p);
    else if (m.got) {
      const a = asked.get(m.got);
      asked.delete(m.got);
      m.blob ? a.ok(m.blob) : a.no(Object.assign(new Error(m.why), { later: m.later }));
    } else if (m.removed || m.unremoved) {
      const a = asked.get(m.removed || m.unremoved);
      asked.delete(m.removed || m.unremoved);
      m.removed ? a.ok(m.n) : a.no(new Error(m.why));
    } else if (m.did || m.undid) {
      const a = asked.get(m.did || m.undid);
      asked.delete(m.did || m.undid);
      m.did ? a.ok(m.value) : a.no(new Error(m.why));
    } else if (m.key) onkey(m.key, m.why, m);
    else if (m.left) location.replace('/');
    else if (m.moved != null) turning.ok(m.moved);
    else if (m.unmoved) turning.no(new Error(m.unmoved));
    else if (m.getting) asked.get(m.getting)?.progress(m.p);
    else if (m.done || m.failed) {
      const job = jobs.get(m.done || m.failed);
      m.failed ? job.no(new Error(m.why)) : job.ok(m.made);
      jobs.delete(m.done || m.failed);
      for (const f of job.files) {
        f.waiting--; fresh.add(f.id); sent.add(f.id);
        if (m.failed) f.sync = { state: 'stuck', why: m.why, fix: 'Try again', again: () => again(job) };
        else { f.there = true; const v = f.v[f.v.length - 1], made = m.made?.[f.id]; if (made && v && !v.ver) v.made = made; }
      }
      onsync(job.files);
    }
  }
  function start(on) {
    ({ view: onview, state: onstate, sync: onsync } = on);
    port = program || Phone ? new Worker('worker.js') : new SharedWorker('worker.js').port;
    port.onmessage = hear;
    addEventListener('pagehide', () => port.postMessage({ bye: true }));
    addEventListener('pageshow', () => port.postMessage({ hello: WIN }));
    port.postMessage({ hello: WIN });
    if (Phone) for (const e of ['visibilitychange', 'focus', 'pageshow']) addEventListener(e, () => port.postMessage({ hidden: document.hidden }), true);
    // For as long as this window is there it holds this, so that the worker can tell which drafts nobody writes on any more.
    navigator.locks?.request('allodial-window-' + WIN, () => new Promise(() => {})).catch(() => {});
    answered();
    program?.postMessage('hello');
  }

  // What the engine said last about each file, and which of them the page hasn't taken over since. It only tells what is different.
  // What it has done since then isn't in there yet.
  const latest = new Map(), fresh = new Set(), sent = new Set();
  let people = '';
  function heard(view) {
    sent.clear();
    if (view.whole) latest.clear();
    for (const id of view.gone || []) latest.delete(id);
    for (const e of view.files) { latest.set(e.id, e); fresh.add(e.id); }
  }

  /** Puts what the engine knows into the page's own files. What is still being changed here is left alone until
   *  the engine has heard of it. */
  function merge(files, view) {
    const names = new Map(view.computers.map(([n, name]) => [n, name])), who = (n) => (n === view.me ? HERE : names.get(n) || `Computer ${n}`);
    const now = JSON.stringify([view.me, ...names]);
    if (now !== people) { people = now; for (const id of latest.keys()) fresh.add(id); } // every version says who made it
    for (const id of fresh) {
      const e = latest.get(id);
      let f = files.get(id);
      if (f && (f.waiting || f.sync.state === 'stuck')) continue;
      fresh.delete(id);
      if (!e) continue;
      if (!f) files.set(e.id, (f = { id: e.id, v: [], sync: { state: 'safe' } }));
      // What was just sent from here doesn't have to be fetched to be shown. Somebody else may have written since, so the newest isn't always the one.
      const mine = f.v[f.v.length - 1], theirs = e.life[e.life.length - 1], own = mine?.made && e.life.find((l) => l[6] === mine.made);
      if (own && mine.body?.blob && !bodies.has(own[8])) bodies.set(own[8], mine.body);
      f.v = e.life.map(([t, by, act, name, parent, gone, ver, size, hash]) => ({ t, by: who(by), act, name, parent, gone, ver, size, body: e.folder ? undefined : known(e.id, ver, size, hash) }));
      for (const v of f.v.slice(0, -1)) outdated(v.body);
      f.type = e.folder ? 'folder' : typeOf(theirs[3]);
      f.head = e.head;
      f.apart = e.apart;
      f.clash = null;
      f.sync = e.moving ? { state: 'moving', p: Math.max(0.9, f.sync.p || 0) } : { state: 'safe' };
    }
    for (const [id, f] of files) if (!latest.has(id) && !sent.has(id) && !f.waiting && f.sync.state !== 'stuck') files.delete(id);
    // A file with the other version is one also while something is being saved, or a program would take it for one of its own.
    const aside = new Set([...latest.values()].flatMap((e) => e.sides));
    for (const f of files.values()) if (!f.waiting || aside.has(f.id)) f.side = aside.has(f.id);
    for (const e of latest.values()) {
      if (!e.clash) continue;
      const f = files.get(e.id), other = files.get(e.clash);
      if (!f || !other || f.waiting || other.waiting) continue;
      f.clash = { ...other.v[0], file: other, base: e.base && (f.v.find((v) => v.ver === e.base) || { ver: e.base, body: body({ from: [f.id, e.base] }) }) };
    }
    letOld(files);
  }

  /** Goes on with the next key, and with a moment also puts everything back to how it was then. */
  let turning = null;
  /** Gives how many files went back, or -1 if that didn't work. The key is changed then all the same, and `only` tries the rest. */
  const nextKey = (to, only) => new Promise((ok, no) => { turning = { ok, no }; port.postMessage({ next: { to, only } }); });

  /** How many days old versions stay, on all computers. 0 is for ever. */
  const keepFor = (days) => tell('keep', days);
  /** Everything in these files that isn't in use, or the last time that was asked for, taken back. */
  const letGo = (files, gone) => new Promise((ok, no) => { asked.set(++next, { ok, no }); port.postMessage({ remove: next, files, gone }); });

  // ---- the key ------------------------------------------------------------------------------------------------

  const tell = (what, value) => new Promise((ok, no) => { asked.set(++next, { ok, no }); port.postMessage({ do: what, id: next, value }); });
  let onkey = () => {};
  const APP = 'http://127.0.0.1:47110/authorize';
  /** Asks the Allodial Key app, which has a page of its own for that. Its answer comes back to a page of ours, sealed
   *  so that only this browser's worker can open it. It gives the newest key and all it gave before.
   *  Those numbered in `earlier` can take a confirmation each on a signing device, so only ask for one that is missing.
   *  With `shows` the answer only counts to show that somebody may add a device. */
  async function askApp(heard, earlier = [], shows) {
    if (!program && !['127.0.0.1', 'localhost'].includes(location.hostname)) throw new Error('Allodial Key can only open a Drive that runs on this computer so far.');
    const to = await tell('askApp', !!shows);
    onkey = heard;
    const q = new URLSearchParams({ action: 'key', context: 'program:allodial-suite', to, return: program ? 'http://127.0.0.1:7391/' : location.origin + '/', ...(earlier.length ? { earlier: earlier.join() } : {}) });
    return `${APP}?${q}`;
  }
  /** The page that brings the answer. The window that asked for it goes on by itself, so this one can close. */
  const ANSWER = '#allodial-key=';
  function answered() {
    if (!location.hash.startsWith(ANSWER)) return;
    const value = location.hash.slice(ANSWER.length);
    history.replaceState(null, '', '/');
    tell('answer', value).catch(() => {}).then(() => window.close());
  }
  // When and where somebody moved the mouse, touched the page or pressed a key. It is mixed into the words of a new key, beside
  // what the random source of the browser gives, and it isn't kept. Which key it was is left out.
  const moves = [];
  const moved = (e) => { if (moves.length < 6000) moves.push(performance.now(), e.timeStamp, e.clientX ?? 0, e.clientY ?? 0); };
  for (const what of ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'keyup']) addEventListener(what, moved, { passive: true, capture: true });
  const keys = { askApp, words: (w) => tell('words', w), newWords: () => tell('newWords', new Uint8Array(new Float64Array(moves).buffer)), check: (w) => tell('check', w), drawing: (w) => tell('drawing', w), forApp: (app, w) => tell('forApp', [app, w]), share: (w) => tell('share', w), handed: (part) => tell('handed', part), choose: (p) => tell('choose', p), password: (p) => tell('password', p), look: () => tell('try'), begin: () => tell('begin'), again: () => tell('again'), device: (step, value) => tell('device', [step, value]), leave: () => { if (desktop?.folder?.at) desktop.stop(); port.postMessage({ leave: true }); } };

  /** Where the files are. web/servers.js says what each of these does. */
  const storage = (what, value) => tell('storage', [what, value]);

  // ---- drafts ---------------------------------------------------------------------------------------------------

  const WIN = newId(), asking = (m) => new Promise((ok, no) => { asked.set(++next, { ok, no }); port.postMessage({ ...m, id: next }); });
  /** What isn't saved yet is written down on this computer, encrypted. `about` says which file it is and which version it goes on from. */
  const drafts = {
    put: (about, bytes) => asking({ draft: 'put', key: `${about.file}.${WIN}`, about, bytes }),
    over: (file) => asking({ draft: 'over', key: `${file}.${WIN}` }).catch(() => {}),
    left: () => asking({ draft: 'left' }),
    bytes: async (d) => (await asking({ draft: 'bytes', key: d.key, list: d.list })).arrayBuffer().then((b) => new Uint8Array(b)),
  };

  // ---- the desktop app ------------------------------------------------------------------------------------------

  // The program this page runs in, if it isn't a browser. It can keep a folder on this computer the same.
  const program = location.protocol === 'allodial:' ? window.webkit.messageHandlers.drive : null;
  const said = (what, more) => program.postMessage(more ? `${what} ${more}` : what);
  const desktop = program && {
    folder: null, changed: () => {}, saved: () => {},
    choose: async () => said('folder', await tell('roots')),
    stop: () => said('stop'), show: () => said('show'), ask: (url) => said('ask', url), close: () => said('close'),
    /** The folder doesn't keep the key either. It gets it once Drive is open, and again when there is a new one. */
    follow: async (generation) => {
      if (generation == null || desktop.told === generation) return;
      desktop.told = generation;
      said('keys', await tell('roots'));
    },
  };
  if (program) {
    window.fromDesktop = (what, x) => {
      if (what === 'folder') { desktop.folder = x; desktop.changed(); }
      else if (what === 'answer') tell('answer', x).catch(() => {});
      else if (what === 'nokey') onkey('no', 'Allodial Key can’t be reached. Start it on this computer, and then try again.');
      else if (what === 'saved') desktop.saved();
    };
  }

  // ---- what the person does -----------------------------------------------------------------------------------

  const jobs = new Map();
  let job = 0;
  /** If the engine has heard of this file. */
  const arrived = (f) => !!(f.head || f.there);
  /** Sends what is still stuck of a job. A file that never arrived goes as it is now, and not as it was then. */
  function again(job) {
    const left = job.files.filter((f) => f.sync.state === 'stuck' && !f.waiting), fresh = left.filter((f) => !arrived(f)), rest = left.filter(arrived);
    if (fresh.length) change(fresh.map((f) => { const v = f.v[f.v.length - 1]; return [f, undefined, v, v]; }));
    for (const f of rest) f.sync = { state: 'moving', p: 0 };
    if (rest.length) commit(job.changes.filter((c) => rest.some((f) => f.id === c.file)), rest);
  }
  function commit(changes, files) {
    const said = new Promise((ok, no) => jobs.set(++job, { changes, files, ok, no }));
    said.catch(() => {}); // most only look at the marks
    for (const f of files) f.waiting = (f.waiting || 0) + 1;
    port.postMessage({ job, changes });
    return said;
  }

  /** `list` has each file with how it was before, what changed, and how it is now. */
  function change(list) {
    const changes = list.map(([f, was, patch, is]) => {
      const c = { file: f.id, place: null, content: null, base: null };
      const back = was?.gone && !is.gone;
      if (!was || back || was.name !== is.name || was.parent !== is.parent) c.place = [is.parent, is.name];
      if (is.gone) c.content = was.gone ? null : ['deleted'];
      else if (f.type === 'folder') c.content = !was || back ? ['folder'] : null;
      else if (patch.ver && (back || patch.ver !== was?.ver)) c.content = ['like', patch.of || f.id, patch.ver];
      else if (back && is.ver) c.content = ['like', f.id, is.ver];
      else if (was && patch.body && patch.body !== was.body && !is.body.blob && is.body.from) c.content = ['like', ...is.body.from]; // an old one that this window has let go of
      else if (!was || back || patch.body && patch.body !== was.body) {
        c.content = ['blob', is.body.blob, is.body.blob.lastModified || Date.now()];
        c.side = patch.with;
        c.goesOn = !!patch.goesOn;
        c.draft = patch.draft;
        c.base = !was ? null : patch.on || (f.waiting ? 'mine' : f.head);
        is.ver = null;
      }
      return c;
    });
    for (const [f] of list) f.sync = { state: 'moving', p: 0 };
    return commit(changes, list.map(([f]) => f));
  }

  /** What was dropped, with the folders and what is in them, as [path, file or null for a folder]. */
  async function dropped(data) {
    const out = [], roots = [...data.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    const plain = [...data.files];
    if (!roots.some((e) => e.isDirectory)) return plain.map((f) => [[f.name], f]);
    const walk = async (e, path) => {
      const here = [...path, e.name];
      if (e.isFile) return out.push([here, await new Promise((ok, no) => e.file(ok, no))]);
      out.push([here, null]);
      const r = e.createReader();
      for (let some; (some = await new Promise((ok, no) => r.readEntries(ok, no))).length; ) for (const k of some) await walk(k, here);
    };
    for (const e of roots) await walk(e, []);
    return out;
  }

  return { start, merge, change, arrived, open, isOpen, save, give, blob: (v, progress) => blobOf(v.body, progress), later, nextKey, letGo, keepFor, keys, storage, drafts, desktop, withText, withFile, typeOf, newId, dropped };
}
