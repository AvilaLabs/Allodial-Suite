// Signing in on a new device with one where Drive is open already. Each of the two reads a code from the screen of the other, and nothing
// goes over a network. docs/STORAGE.md has the protocol in section 2. All that is secret happens in the worker. This only gets the codes and
// the letters that a person compares, and it asks the worker to forget everything when somebody leaves.
'use strict';

const Device = (() => {
  const SHORT = 180e3; // as the engine has it
  const onPhone = typeof Phone !== 'undefined' && !!Phone;
  const FILES = real?.desktop || onPhone ? 'The files in this app are only here so far. The new device has your key then, and shows them once both can reach the same place.'
    : 'A phone or another computer has your key then, and shows these files once it can reach the same place as this browser. So far only other browsers on this computer can.';
  let now = null, came = null; // what somebody is at, and the name of the device whose key was just taken over
  const tell = (step, value) => real.keys.device(step, value);
  const button = (text, onclick, solid) => h('button', { class: solid ? 'solid' : 'quiet', onclick }, text);
  const say = (text) => h('p', {}, text), note = (text) => h('p', { class: 'note' }, text);

  /** Forgets it, here and in the worker. */
  function over() {
    if (!now) return;
    now.eye?.stop();
    clearTimeout(now.timer);
    now = null;
    tell('over').catch(() => {});
  }
  function begin(show) {
    over();
    return (now = { show, eye: null, timer: 0 });
  }
  /** A code and what belongs to it count for three minutes. */
  function until(me, end) {
    clearTimeout(me.timer);
    me.timer = setTimeout(() => { if (now === me) { over(); end(); } }, SHORT);
  }

  /** If this one can see at all. It is asked before anybody has done something in vain. The app for phones asks Android itself. */
  async function sees() {
    if (typeof Scan === 'undefined' || !navigator.mediaDevices) return false;
    if (onPhone) return true;
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => null);
    return !all || all.some((d) => d.kind === 'videoinput');
  }

  // ---- what both of them show ---------------------------------------------------------------------------------------

  const step = (n) => h('p', { class: 'device-step' }, `Step ${n} of 3`);
  const letters = (s) => h('p', { class: 'device-letters', 'aria-label': [...s].join(' ') }, h('span', {}, s.slice(0, 4)), h('span', {}, s.slice(4)));
  // The longer of the two has up to 192 bytes, which at this level just go into 49x49 cells. At level M it would take more and smaller ones.
  const code = (bytes) => h('div', { class: 'device-code' }, Scan.write(bytes, { level: 'L', label: 'A code for the camera of the other device' }));

  /** Looks for a code. `use` throws if it isn't the right one, and then this goes on looking. */
  function look(me, { n, title, text, more, use, none, left }) {
    const hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
    let busy = false, last = '', shown = false, failed = null;
    const eye = Scan.camera({
      async onread(bytes) {
        const which = bytes.join();
        if (busy || now !== me || which === last) return;
        [busy, last] = [true, which];
        hint.textContent = 'One moment';
        try { await use(bytes); } catch (e) { if (now === me) hint.textContent = e.message; } finally { busy = false; }
      },
      onfail(why, kind) { failed = [why, kind]; if (shown && now === me) none(...failed); },
    });
    me.eye = eye;
    if (failed) return none(...failed);
    me.show(title, [step(n), say(text), h('div', { class: 'device-eye' }, eye), hint, more && note(more)], [left]);
    shown = true;
  }
  const shut = (me) => { me.eye?.stop(); me.eye = null; };

  function compare(me, { n, s, text, no, yes }) {
    const right = button('Yes, the same', async () => { right.disabled = true; await yes(); }, true);
    const never = button('No', no);
    never.dataset.back = ''; // what the back button of a phone presses
    me.show('Do both show the same letters?', [step(n), letters(s), say(text)], [never, right]);
  }

  /** Android asks about the camera only so many times. After that it can only be allowed in the settings. */
  const allow = (kind) => onPhone && kind === 'refused' && h('p', {}, h('button', { class: 'link', onclick: Phone.settings }, 'Open the settings'));

  // ---- the new device ------------------------------------------------------------------------------------------------

  /** `at` is the first start: how it shows something, where back leads, what takes words, and what lets somebody choose a password. */
  async function signIn(at) {
    const me = begin((title, kids, actions) => at.step(h('h1', {}, title), ...kids.filter(Boolean), h('div', { class: 'actions' }, actions)));
    const again = () => signIn(at), back = () => button('Back', () => { over(); at.back(); });
    const trouble = (title, text) => { over(); me.show(title, [say(text)], [back(), button('Start again', again, true)]); };
    const late = () => trouble('That took too long', 'A code counts for three minutes. What was made for it is forgotten, and nothing was opened.');
    const none = (why, kind) => { over(); me.show('The camera can’t be used', [say(why || 'Drive found no camera on this device, and it needs one to read the code of the other.'), allow(kind), say('You can type your key instead.')], [back(), h('span', {}, why ? button('Try again', again) : null, button('Type my key', () => at.words(), true))]); };
    if (!(await sees())) return now === me && none();
    let mine;
    try { mine = await tell('new'); } catch (e) { return now === me && trouble('That didn’t work', e.message); }
    if (now !== me) return;
    until(me, late);
    me.show('Show this to your other device', [step(1), say('Open Drive there, press the picture at the top right and choose “Add a device”. Hold this code in front of its camera until that one shows a code too.'), code(mine.code), letters(mine.letters)],
      [back(), button('Read its code', read, true)]);

    function read() {
      look(me, { n: 2, title: 'Read the code on the other one', text: 'Hold this camera in front of the code that your other device shows now.', none, left: back(), async use(bytes) {
        const s = await tell('read', bytes);
        if (now !== me) return;
        shut(me);
        until(me, late);
        compare(me, { n: 3, s, text: 'Look at your other device. If the letters below its code are others, somebody else made the code that was read here, and they could read what you add.',
          no: () => trouble('Nothing was opened', 'The code didn’t come from your other device, so what was in it is forgotten. Start again, and make sure that this camera sees only your own device.'), yes });
      } });
    }
    async function yes() {
      try {
        const name = await tell('yes');
        if (now !== me) return;
        clearTimeout(me.timer); // now there is a password to think of, and the worker gives ten minutes for that
        await at.choose(async () => { await tell('use'); clearTimeout(me.timer); [now, came] = [null, name]; }, () => { over(); at.back(); });
      } catch (e) { if (now === me) trouble('That didn’t work', e.message); }
    }
  }

  /** The files are there for the first time, or there are none because this device can't reach those of the other one. */
  function arrived() {
    if (came === null) return;
    const from = came ? `“${came}”` : 'your other device';
    came = null;
    if (S.files.size || S.computers.some((c) => !c.here)) return toast(`${HERE} is signed in`);
    const box = dialog();
    box.append(h('h2', {}, `${HERE} is signed in`), say(`It has the same key as ${from} now, and nothing from there is here. If there are files on that one, each of the two still keeps its own. They show here once both can reach the same place.`),
      h('div', { class: 'actions end' }, button('Continue', () => box.shut(), true)));
    box.showModal();
  }

  // ---- the device where Drive is open ---------------------------------------------------------------------------------

  /** What the page about the computers, or about the phone, says of this. */
  const section = () => h('div', { class: 'conn' }, h('strong', {}, 'A new device'), h('p', {}, 'It gets your key from this one, and you don’t have to type it. Each of the two reads a code from the screen of the other.'),
    h('button', { class: 'quiet edge', onclick: add }, 'Add a device'));

  function add() {
    const box = dialog('device-box');
    box.addEventListener('close', over);
    start(box);
    box.showModal();
  }
  async function start(box) {
    const me = begin((title, kids, actions) => {
      box.replaceChildren(h('h2', {}, title), ...kids.filter(Boolean), h('div', { class: 'actions end' }, actions));
      (box.querySelector('[autofocus]') || box.querySelector('.actions button'))?.focus({ preventScroll: true });
    });
    const again = () => start(box), cancel = (text = 'Cancel') => button(text, () => box.shut());
    const trouble = (title, text) => { over(); me.show(title, [say(text)], [cancel('Close'), button('Start again', again, true)]); };
    const late = () => trouble('That took too long', 'What was begun here counts for three minutes. No device was added.');
    const none = (why, kind) => { over(); me.show('The camera can’t be used', [say(why || 'Drive found no camera on this device, and it needs one to read the code of the new one.'), allow(kind), say('Without it, open Drive on the new device with the key on your paper or with the Allodial Key app.')], [cancel('Close'), why && button('Try again', again, true)].filter(Boolean)); };
    me.show('Add a device', [say('One moment')], [cancel()]);
    if (!(await sees())) return now === me && none();
    let needs;
    try { needs = await tell('may'); } catch (e) { return now === me && trouble('That can’t be done now', e.message); }
    if (now !== me) return;
    until(me, late);
    if (needs === 'password') password();
    else if (needs === 'app') app();
    else me.show('Add a device', [say(needs === 'try' ? 'This Drive is under test words that everybody knows, so anybody can open it. The new device opens the same one.' : `${onPhone ? 'Whoever holds this phone while Drive is open can add a device.' : 'Drive opens here without asking, so whoever sits here can add a device.'} It can then read and change all your files.`)], [cancel(), button('Continue', read, true)]);

    function password() {
      const field = h('input', { type: 'password', class: 'secret', placeholder: 'Password', 'aria-label': 'Password', autofocus: true, autocomplete: 'current-password' }), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
      const ok = button('Continue', async () => {
        if (!field.value) return field.focus();
        ok.disabled = true;
        hint.textContent = 'One moment';
        try { await tell('may', field.value); field.value = ''; if (now === me) { until(me, late); read(); } } catch (e) { hint.textContent = e.message; ok.disabled = false; field.focus(); field.select(); }
      }, true);
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!ok.disabled) ok.click(); } });
      me.show('Add a device', [say('It can then read and change all your files, so Drive asks for the password first.'), field, hint], [cancel(), ok]);
    }
    /** The answer only shows who is here. Nothing in it is used for anything else. */
    function app(earlier = []) {
      const spot = h('div', { class: 'typing' }), put = (...kids) => spot.replaceChildren(...kids);
      put.here = () => spot.isConnected && now === me;
      me.show('Say yes in the Allodial Key app', [say('The new device can then read and change all your files, so Drive asks the app first.'), spot], [cancel()]);
      const no = (why) => put(h('p', { class: 'hint', role: 'alert' }, why), button('Try again', () => app()));
      const but = () => (earlier.length ? no('This Allodial Key doesn’t have the key that your files here are under.')
        : put(h('p', { class: 'hint', role: 'alert' }, 'What came isn’t the key that your files here are under. Allodial Key can look for that one, and your signing device may ask you to confirm it.'), button('Ask for it', () => app([S.number]))));
      fromApp(put, () => { until(me, late); read(); }, no, but, earlier, true).catch((e) => no(e.message));
    }
    function read() {
      look(me, { n: 1, title: 'Read the code on the new device', text: 'Open Drive there. Choose “I have an Allodial Key” and then “Sign in with another device”. Hold its code in front of this camera.', none, left: cancel(),
        more: 'If Drive there has files of its own already, it can’t join this one yet.', async use(bytes) {
          const s = await tell('look', bytes);
          if (now !== me) return;
          shut(me);
          until(me, late);
          compare(me, { n: 2, s, text: 'Look at the new device. If the letters below its code are others, somebody else’s device would get your key.',
            no: () => trouble('No device was added', 'The code didn’t come from your new device. Nothing about your key was shown. Start again, and make sure that this camera sees only your own device.'), yes });
        } });
    }
    async function yes() {
      let mine;
      try { mine = await tell('give'); } catch (e) { return now === me && trouble('That didn’t work', e.message); }
      if (now !== me) return;
      until(me, () => me.show('The code is gone', [say('It was here for three minutes. If the new device is open now, you’re done.')], [button('Start again', again), button('Done', () => box.shut(), true)]));
      me.show('Show this to the new device', [step(3), say('Hold it in front of the camera there. That one asks you to compare these letters too.'), code(mine.code), letters(mine.letters), note(FILES)], [button('Done', () => box.shut(), true)]);
    }
  }

  return { add, section, signIn, arrived };
})();
