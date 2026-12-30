// What only the app on a phone needs. The page is the same as everywhere else, and in a browser and in the desktop app `Phone` is
// null. The app hands the page one end of a channel, and everything either of them wants from the other goes through that.
'use strict';

const Phone = location.host !== 'allodial.invalid' ? null : (() => {
  let port = null, first = [], hello = {}, n = 0;
  const waits = new Map(), $$ = (q, e = document) => [...e.querySelectorAll(q)];
  const say = (what, more = {}) => { const m = JSON.stringify({ what, ...more }); if (port) port.postMessage(m); else first.push(m); };
  const ask = (what, more = {}) => new Promise((ok, no) => { waits.set(++n, [ok, no]); say(what, { ...more, n }); });

  // Only the app can send a message that comes from no window at all, and it does so once for each time the page starts.
  addEventListener('message', (e) => {
    if (port || e.source || e.data !== 'allodial' || !e.ports[0]) return;
    e.stopImmediatePropagation();
    port = e.ports[0];
    port.onmessage = ({ data }) => hear(JSON.parse(data));
    for (const m of first) port.postMessage(m);
    first = [];
  });
  function hear(m) {
    if (m.n) { const w = waits.get(m.n); waits.delete(m.n); if (m.why != null) w?.[0]({ why: m.why }); else w?.[0](m); return; }
    if (m.what === 'hello') { hello = m; if (popped?.phone) popped.phone(); }
    else if (m.what === 'back') back();
    else if (m.what === 'go') go_(m.kind);
    else if (m.what === 'given') given(m);
    else if (m.what === 'printed') { dispatchEvent(new Event('afterprint')); }
    else if (m.what === 'place') return_(m.place);
    look();
  }

  // ---- files in and out ---------------------------------------------------------------------------------------

  let line = null, asked = 0;
  const jobs = new Map();
  function carry(does, more) {
    if (!line) {
      line = new Worker('phone/line.js');
      line.onmessage = ({ data: m }) => { const [ok, no] = jobs.get(m.n); jobs.delete(m.n); if ('why' in m) no(new Error(m.why)); else ok(m.ok); };
    }
    return new Promise((ok, no) => { jobs.set(++asked, [ok, no]); line.postMessage({ n: asked, does, ...more }); });
  }
  /** What another app gave, or the camera. With `open` somebody opened it with this app, and otherwise it was shared. */
  async function given({ files, open, text }) {
    if (text != null) files = [{ name: text.name, blob: new Blob([text.text]) }];
    const said = toast(files.length === 1 ? `Bringing in ${files[0].name}` : `Bringing in ${words.count(files.length, 'file')}`, null, null, true), made = [];
    let why = null;
    if (open) { const v = document.querySelector('dialog.viewer'); if (v?.leave) await v.leave(true); }
    for (const g of files) try {
      const blob = g.blob || await carry('take', { id: g.id }), parent = S.view === 'files' ? S.folder : null, id = real.newId(), f = { id, type: real.typeOf(g.name), v: [], sync: { state: 'safe' } };
      S.files.set(id, f);
      change([[f, { name: freeName(g.name, parent), parent, gone: false, body: real.withFile(blob), size: blob.size }]], 'added');
      made.push(f);
    } catch (e) { why = `${g.name} can’t be read`; }
    said.end();
    render();
    if (open && made.length === 1) view(made[0]);
    if (why) return toast(why);
    toast(made.length === 1 ? `${cur(made[0]).name} is in Drive now` : `${words.count(made.length, 'file')} are in Drive now`, 'Undo', async () => {
      await document.querySelector('dialog.viewer')?.leave?.(true);
      change(made.map((f) => [f, { gone: true }]), 'deleted'); render();
    });
  }
  async function save(blob, name) {
    const r = await ask('save', { name });
    if (r.why != null) return r.why && toast(r.why);
    const said = toast(`Saving ${name}`, null, null, true);
    try { await carry('give', { id: r.id, blob }); said.end(); toast('Saved'); } catch (e) { said.end(); toast(`It couldn’t be saved. ${e.message}`); }
  }
  // Every program saves a file by pressing a link that nobody sees. A WebView can't, so it goes to the app instead.
  const blobs = new Map(), make = URL.createObjectURL.bind(URL), forget = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (b) => { const u = make(b); blobs.set(u, b); return u; };
  URL.revokeObjectURL = (u) => { blobs.delete(u); forget(u); };
  const press = HTMLAnchorElement.prototype.click, isSave = (a) => a?.hasAttribute('download') && blobs.has(a.href);
  HTMLAnchorElement.prototype.click = function () { if (isSave(this)) save(blobs.get(this.href), this.download || 'File'); else press.call(this); };
  addEventListener('click', (e) => { const a = e.target.closest?.('a[download]'); if (isSave(a)) { e.preventDefault(); save(blobs.get(a.href), a.download || 'File'); } }, true);

  async function camera() { const r = await ask('camera'); if (r.why) toast(r.why, r.settings && 'Settings', r.settings && settings); }
  /** The settings that Android has for this app. After two refusals it doesn't ask about the camera any more, and it can only be allowed there. */
  const settings = () => say('settings');
  /** The picture of the camera as a stream, for reading a code. Android asks the first time. The error has words for people, and `settings` is true
   *  in it if that is where it can be allowed. The camera goes off when the app is left, and the track then says `ended`. */
  async function film() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const off = () => {
        if (!document.hidden) return;
        document.removeEventListener('visibilitychange', off);
        for (const t of stream.getTracks()) if (t.readyState === 'live') { t.stop(); t.dispatchEvent(new Event('ended')); }
      };
      document.addEventListener('visibilitychange', off);
      off();
      return stream;
    } catch (e) {
      const no = e.name === 'NotAllowedError';
      throw Object.assign(new Error(no ? 'Drive may not use the camera.' : 'This phone has no camera that works right now.'), { settings: no });
    }
  }

  // ---- printing, the screen, and what a page can't do here ---------------------------------------------------------

  // Android draws the page several times while somebody looks at how it will be, and WebView says each time that it is over. The app
  // says when it really is.
  for (const what of ['beforeprint', 'afterprint']) addEventListener(what, (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);
  const PAPER = { a3: [297, 420], a4: [210, 297], a5: [148, 210], letter: [215.9, 279.4], legal: [215.9, 355.6] };
  /** The size of the paper that a program wants, in mm, from its own rule for it. */
  function paper() {
    const all = [...document.styleSheets, ...document.adoptedStyleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }).filter((r) => r instanceof CSSPageRule).map((r) => r.style.getPropertyValue('size')).filter(Boolean);
    const s = (all.at(-1) || '').toLowerCase(), IN = { mm: 1, cm: 10, in: 25.4, px: 25.4 / 96, pt: 25.4 / 72 };
    let [w, h] = [...s.matchAll(/([\d.]+)(mm|cm|in|px|pt)/g)].map(([, n, u]) => n * IN[u]);
    if (!w) [w, h] = PAPER[Object.keys(PAPER).find((k) => s.split(' ').includes(k))] || (/-(US|CA|MX|PH)$/.test(navigator.language) ? PAPER.letter : PAPER.a4);
    h ||= w;
    return /landscape/.test(s) && h > w ? [h, w] : [w, h];
  }
  window.print = () => { dispatchEvent(new Event('beforeprint')); const [w, h] = paper(); say('print', { name: document.title, w, h }); };
  let holds = 0;
  const awake = () => tell('awake', { on: holds > 0 || !!document.fullscreenElement || !!document.querySelector('.sl-show') });
  if (!navigator.wakeLock) Object.defineProperty(navigator, 'wakeLock', { value: { async request() {
    holds++; awake();
    const lock = new EventTarget();
    lock.released = false; lock.type = 'screen';
    lock.release = async () => { if (lock.released) return; lock.released = true; holds--; awake(); lock.dispatchEvent(new Event('release')); };
    return lock;
  } } });
  // Nothing here needs these, and they could reach the network without asking the app.
  for (const what of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) delete window[what];

  // ---- back -------------------------------------------------------------------------------------------------------

  const there = (e) => e.isConnected && !e.hidden && e.getClientRects().length > 0;
  const POPS = '.popup, .docs-menu, .docs-pop, .docs-sheetlet, .sl-menu, .sl-pop, .nt-menu, .nt-pop';
  const pops = () => $$(POPS).filter(there), boxes = () => $$('dialog[open]');
  const key = (e, key) => e.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
  /** Where the app began, which is the last place before it is left. The sign of a program begins on its page. */
  let home = { view: 'files', kind: null };
  const deep = () => pops().length > 0 || boxes().some((b) => !b.classList.contains('start') || backOf(b)) || !!document.fullscreenElement
    || S.tape || S.query || S.picked.size > 0 || !!S.folder || S.view !== home.view || S.kind !== home.kind;
  const backOf = (box) => $$('.actions button', box).find((b) => b.textContent === 'Back' || 'back' in b.dataset);

  /** Closes what Escape closes in a program on a computer, such as a note or what was found, and says if there was anything. Drive keeps
   *  Escape from closing the file itself, which counts as nothing. */
  async function escape(box) {
    const keep = $$('button[aria-label="Keep what was typed"]', box).find(there); // Escape would throw it away
    if (keep) { keep.click(); return true; }
    const el = box.program?.el || box.firstElementChild, a = document.activeElement, e = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
    let used = false, kept = 0;
    e.preventDefault = () => { kept++; }; // and it isn't marked, since some programs leave alone what is
    e.stopPropagation = () => { used = true; Event.prototype.stopPropagation.call(e); };
    e.stopImmediatePropagation = () => { used = true; Event.prototype.stopImmediatePropagation.call(e); };
    const after = () => { used ||= kept > 0; }, seen = new MutationObserver(() => { changed = true; });
    let changed = false;
    seen.observe(el, { subtree: true, childList: true, attributes: true, characterData: true });
    el.addEventListener('keydown', after);
    const r = el.getBoundingClientRect(), middle = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    ([a, middle].find((x) => x !== el && el.contains(x)) || el).dispatchEvent(e);
    el.removeEventListener('keydown', after);
    // Some take the key without having anything to close.
    if (used || kept > 1) await new Promise((r) => { setTimeout(r, 60); });
    seen.disconnect();
    return changed && (used || kept > 1);
  }
  async function back() {
    const pop = pops().at(-1), box = boxes().at(-1);
    if (popped) return closePopup();
    if (pop) {
      key(pop.contains(document.activeElement) ? document.activeElement : pop, 'Escape');
      if (there(pop)) document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      return;
    }
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    if (box) {
      if (box.classList.contains('start')) { const b = backOf(box); return b ? b.click() : say('leave'); }
      if (box.classList.contains('sl-show')) return key(box, 'Escape');
      if (!box.classList.contains('viewer')) {
        if (box.dispatchEvent(new Event('cancel', { cancelable: true })) && box.open) box.close();
        return;
      }
      if (box.program?.back?.() || await escape(box)) return;
      if (box.classList.contains('almail-viewer')) return Mail.drive.hide();
      return box.back();
    }
    if (S.tape) return leaveTime();
    if (S.query) { search.value = S.query = ''; search.blur(); return render(); }
    if (S.picked.size) { S.picked.clear(); return picks(); }
    if (S.view === 'files' && S.folder) return go('files', cur(S.files.get(S.folder)).parent);
    if (S.view !== home.view || S.kind !== home.kind) return go(home.view, null, null, home.kind);
    say('leave');
  }

  // ---- where somebody is, for the app to know --------------------------------------------------------------------------

  const told = {};
  const tell = (what, m) => { const s = JSON.stringify(m); if (told[what] === s) return; told[what] = s; say(what, m); };
  const rgb = (s) => { const c = (s.match(/[\d.]+/g) || []).map(Number); return s.startsWith('color(') ? [...c.slice(-(c.length > 3 ? 4 : 3)).slice(0, 3).map((x) => x * 255), c.length > 3 ? c[3] : 1] : [c[0] || 0, c[1] || 0, c[2] || 0, c.length > 3 ? c[3] : 1]; };
  const on = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3]));
  /** The bars of the system lie on the colors that the page has there, and get lighter or darker with a box over it. */
  function colorAt(y) {
    const layers = [];
    // A box lies on a layer of its own that covers everything, and which isn't an element.
    for (const e of document.elementsFromPoint(innerWidth / 2, y)) {
      const r = e.tagName === 'DIALOG' && e.getBoundingClientRect();
      if (!r || y >= r.top && y <= r.bottom) layers.push(rgb(getComputedStyle(e).backgroundColor));
      if (r) layers.push(rgb(getComputedStyle(e, '::backdrop').backgroundColor));
      if (layers.some((c) => c[3] >= 1)) break;
    }
    let c = [...rgb(getComputedStyle(document.body).backgroundColor).slice(0, 3)];
    for (const l of layers.reverse()) c = on(l, c);
    return `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
  }
  const TITLE = 'Allodial Drive';
  function look() {
    if (typeof S === 'undefined') return;
    tell('deep', { on: !!deep() });
    tell('bars', { top: colorAt(1), bottom: colorAt(innerHeight - 2) });
    tell('secret', { on: !!document.querySelector('dialog[open] .pad, dialog.start[open] :is(.words, textarea, .secret)') });
    awake();
    tell('whole', { on: !!document.querySelector('dialog.sl-show[open]') }); // a box can't ask for the whole screen itself
    if (!S.ready) return;
    const file = document.querySelector('dialog.viewer')?.file, mail = !!document.querySelector('.almail-viewer');
    const kind = mail ? 'mail' : file ? S.files.get(file)?.type : S.view === 'app' ? S.kind : null;
    tell('place', { place: { view: S.view, folder: S.folder, kind: S.kind, file: file || null, mail, home } });
    tell('named', { kind: PROGRAMS[kind]?.app || 'drive', name: PROGRAMS[kind]?.name ? `Allodial ${PROGRAMS[kind].name}` : TITLE });
    tell('favorites', { kinds: Me.apps().slice(0, 4).map((k) => PROGRAMS[k].app) });
  }
  let soon = 0, later = 0;
  /** After whatever happens now, and again once things have glided to their places. */
  const watch = () => { soon ||= requestAnimationFrame(() => { soon = 0; look(); }); clearTimeout(later); later = setTimeout(look, 350); };

  /** The sign of a program was pressed. What is open is closed first, as always. */
  async function go_(app) {
    const kind = Object.keys(PROGRAMS).find((k) => PROGRAMS[k].app === app && OWN.some(([o]) => o === k));
    const box = document.querySelector('dialog.viewer');
    if (app === 'drive' || !kind) { home = { view: 'files', kind: null }; return; }
    const open = box?.file && S.files.get(box.file)?.type === kind || kind === 'mail' && box?.classList.contains('almail-viewer');
    if (open || S.view === 'app' && S.kind === kind && !box) return;
    closePopup();
    if (box) { if (box.leave) { if (!await box.leave(true)) return; } else await Mail.drive.hide(); }
    home = PROGRAMS[kind].side ? { view: 'files', kind: null } : { view: 'app', kind };
    openApp(kind);
    watch();
  }
  /** Android ended the app while nobody looked, and somebody comes back to it. */
  function return_(p) {
    if (!p) return;
    home = p.home || home;
    if (p.folder && !S.files.get(p.folder)) p.folder = null;
    go(p.view, p.folder, null, p.kind);
    const f = p.file && S.files.get(p.file);
    if (p.mail) openApp('mail'); else if (f && !cur(f).gone) view(f);
    watch();
  }

  /** Called once the files are there. */
  function ready() {
    document.documentElement.classList.add('phone');
    say('ready');
    watch();
  }
  /** What a finger touched last counts as under the mouse, and would stay marked. What only shows under the mouse stays reachable. */
  function unhover(rules) {
    for (let i = rules.cssRules.length - 1; i >= 0; i--) {
      const r = rules.cssRules[i];
      if (r.selectorText?.includes(':hover')) {
        if (![...r.style].every((p) => /^(background|color$|transform$|box-shadow$|text-decoration|filter$)/.test(p))) continue;
        const keep = r.selectorText.replaceAll(':not(:hover)', '').split(/,(?![^(]*\))/).filter((s) => !s.includes(':hover'));
        if (keep.length) r.selectorText = keep.join(','); else rules.deleteRule(i);
      } else if (r.cssRules?.length) unhover(r);
    }
  }
  function start() {
    document.documentElement.classList.add('phone');
    new MutationObserver(watch).observe(document.body, { childList: true });
    for (const e of ['click', 'pointerup', 'keyup', 'input', 'resize', 'close', 'cancel', 'fullscreenchange', 'focusin']) addEventListener(e, watch, true);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', watch);
    // The light goes out and comes back slowly, and the bars take the color that is there at the end.
    addEventListener('transitionend', (e) => { if (e.propertyName === 'background-color' && e.target.matches?.('.start, #top, main')) watch(); }, true);
    addEventListener('keydown', (e) => { if (e.key === 'Tab') document.documentElement.classList.add('keys'); }, true);
    addEventListener('pointerdown', () => document.documentElement.classList.remove('keys'), true);
    if (!matchMedia('(any-hover: hover)').matches) for (const sheet of document.styleSheets) unhover(sheet);
    watch();
  }
  addEventListener('DOMContentLoaded', start);

  // ---- what somebody can set ------------------------------------------------------------------------------------------

  const switch_ = (name, small, is, act) => {
    const b = h('button', { class: 'switchrow', role: 'switch', 'aria-checked': String(is), onclick: async () => {
      b.disabled = true;
      const r = await act(b.getAttribute('aria-checked') !== 'true');
      b.disabled = false;
      if (r.why) toast(r.why);
      if (r.on !== undefined) b.setAttribute('aria-checked', String(r.on));
    } }, h('span', {}, h('strong', {}, name), small && h('small', {}, small)), h('i', {}));
    return b;
  };
  function panel() {
    return [Servers.away() ? h('div', { class: 'conn' }, h('strong', {}, 'On your server'), h('p', {}, Servers.connection()), h('p', {}, 'Drive only sends and gets something while it’s open. When you leave it, it goes on for ten seconds at most, and with the rest when you’re back.'))
        : h('div', { class: 'conn' }, h('strong', {}, 'Only on this phone'), h('p', {}, 'Your files are in this app, encrypted, and nowhere else. Android doesn’t back them up. If you lose the phone or remove the app they are gone, unless they’re on a server too.'), Servers.can() && h('button', { class: 'quiet edge', onclick: () => Servers.sheet('storage') }, 'Save to a server')),
      Device.section(),
      ...[Kind.section()].filter(Boolean),
      h('div', { class: 'conn' }, h('strong', {}, 'Opening Drive'), switch_('Ask who it is', hello.can ? 'With your fingerprint or your screen lock, each time it starts and after a minute away' : 'Set a screen lock on this phone first', !!hello.lock, async (on) => { const r = await ask('lock', { on }); if (r.on !== undefined) hello.lock = r.on; return r; })),
      ...(S.how === 'try' ? [] : Object.keys(APPS).map(shared)),
      h('div', { class: 'conn' }, h('strong', {}, 'Programs among your apps'), h('p', {}, 'Each program can have a sign of its own beside Drive. It opens straight there.'),
        h('div', { class: 'signs' }, OWN.map(([k, p]) => { const b = switch_(p.name, '', !!hello.signs?.[p.app], async (on) => { const r = await ask('sign', { kind: p.app, on }); if (r.on !== undefined) (hello.signs ??= {})[p.app] = r.on; return r; }); b.prepend(signOf(k)); return b; })))];
  }

  // ---- our other apps, which can have the same key ---------------------------------------------------------------------

  const other = (name, can, could) => ({ name, can, lock: `This phone has no screen lock, so nothing is kept for ${name}, whatever you choose. Set one in Android’s settings first.`,
    choices: [[`Keep a part for ${name}`, 'If you install it, it opens with this key, and you don’t type it. This is how it is if you choose nothing.'],
      ['Keep nothing', `${name} asks for your key. Drive has nothing on this phone with which somebody could ${could}.`],
      [`Another key for ${name}`, 'Nobody can tell that the two belong to one person, not even with both keys. You have a second paper to look after.']] });
  const APPS = { messages: other('Messages', 'write and answer as you', 'write as you'), pay: other('Pay', 'spend what you have there, and talk to people as you', 'spend what you have in Pay') };
  /** `there` is whether that app is on this phone, `can` whether there is a screen lock, `kept` whether there is a part, `choice` what somebody wants, and `people`
   *  whether both show the same people, if that can be said yet. The page can put a part there and never gets it back. */
  const both = { APPS, look: (app) => ask('both', { app }), choose: (app, choice) => ask('choose', { app, choice }), keep: (app, part) => ask('keep', { app, part }), fetch: () => ask('fetch'),
    people: (app, on) => ask('people', { app, on }), have: (on) => say('have', { on }), forget: () => ask('forget') };
  const shared = (app) => {
    const o = APPS[app], box = h('div', { class: 'conn' });
    const show = async () => {
      const is = await both.look(app), on = is.kept ? 0 : is.choice || -1;
      box.replaceChildren(h('strong', {}, `${o.name} and this key`), h('p', {}, !is.can ? o.lock : is.kept ? `There is a part for ${o.name}. It’s sealed, and opens with your fingerprint or your screen lock. With it, ${o.name} can ${o.can}. It’s deleted as soon as ${o.name} has it.`
        : is.choice ? `There is no part for ${o.name}.` : !['made', 'typed', 'used'].includes(Kind.now()) ? `There is no part for ${o.name}. Drive has never seen your words on this phone, so it couldn’t make any.`
          : `There is no part for ${o.name} now. ${o.name} has it already, or it couldn’t be kept when you typed your key.`),
      h('div', { class: 'ways' }, o.choices.map(([name, small], i) => h('button', { class: 'way', 'aria-pressed': String(i === on), onclick: async () => {
        if (i) { await both.choose(app, i); return show(); }
        if (is.kept) return;
        if (!is.can) return toast('Set a screen lock in Android’s settings first');
        type(app, show);
      } }, h('strong', {}, name), h('span', {}, small)))),
      ...(is.people === undefined ? [] : [switch_('Both show the same people', `Whoever you add in Drive shows up in ${o.name}, and the other way round. Turning it off ends that at once. Whoever is in ${o.name} by then stays there.`, is.people, (yes) => both.people(app, yes))]));
    };
    show();
    return box;
  };
  /** The app doesn't have the words any more, so they are needed once to make the part. */
  function type(app, then) {
    const o = APPS[app], box = dialog();
    const f = wordsField(async (list) => {
      await real.keys.check(list);
      await both.choose(app, 0);
      const r = await both.keep(app, await real.keys.forApp(app, list));
      if (!r.on) throw new Error('The phone’s key store doesn’t work');
      box.shut();
      then();
    }, o.choices[0][0]);
    box.append(h('h2', {}, 'Type your key once'), h('p', {}, `The app has forgotten it, and the part for ${o.name} can only be made from it. It forgets it again right after.`), h('p', { class: 'note' }, FIRST.asked), f.area, f.hint,
      h('div', { class: 'actions' }, h('button', { class: 'quiet', onclick: box.shut }, 'Cancel'), f.ok));
    box.showModal();
  }

  /** One short beat under the finger, as when a key turns. */
  const tick = () => say('tick');
  /** A meeting has a window and a process of its own, so what it needs is handed over. */
  async function meeting(give) { try { const o = await give(); if (o) say('meeting', { given: JSON.stringify(o) }); } catch (e) { toast(e.message); } }
  return { both, ready, panel, camera, film, settings, save, tick, meeting, look: watch, get lock() { return hello.lock; } };
})();
