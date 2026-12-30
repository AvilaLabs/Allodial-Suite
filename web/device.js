// Signing in on a new device with one where Drive is open already. Each of the two reads a code from the screen of the other, and nothing
// goes over a network. docs/STORAGE.md has the protocol in section 2. All that is secret happens in the worker. This only gets the codes and
// the letters that a person compares, and it asks the worker to forget everything when somebody leaves.
'use strict';

const Device = (() => {
  const SHORT = 180e3; // as the engine has it
  const onPhone = typeof Phone !== 'undefined' && !!Phone;
  const FILES = real?.desktop || onPhone ? 'Your files are only on this device for now. The new device will show them once both use the same server.'
    : 'The new device will show these files once it uses the same server. For now, only other browsers on this computer can.';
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
  const code = (bytes) => h('div', { class: 'device-code' }, Scan.write(bytes, { level: 'L', label: 'Code to scan with the other device' }));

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
    me.show('Do both devices show the same letters?', [step(n), letters(s), say(text)], [never, right]);
  }

  /** Android asks about the camera only so many times. After that it can only be allowed in the settings. */
  const allow = (kind) => onPhone && kind === 'refused' && h('p', {}, h('button', { class: 'link', onclick: Phone.settings }, 'Open the settings'));

  // ---- the new device ------------------------------------------------------------------------------------------------

  /** `at` is the first start: how it shows something, where back leads, what takes words, and what lets somebody choose a password. */
  async function signIn(at) {
    const me = begin((title, kids, actions) => at.step(h('h1', {}, title), ...kids.filter(Boolean), h('div', { class: 'actions' }, actions)));
    const again = () => signIn(at), back = () => button('Back', () => { over(); at.back(); });
    const trouble = (title, text) => { over(); me.show(title, [say(text)], [back(), button('Start again', again, true)]); };
    const late = () => trouble('That took too long', 'The code expired after three minutes. Nothing was opened.');
    const none = (why, kind) => { over(); me.show('Camera not available', [say(why || 'You need a camera to scan the code on the other device.'), allow(kind), say('You can enter your key instead.')], [back(), h('span', {}, why ? button('Try again', again) : null, button('Enter my key', () => at.words(), true))]); };
    if (!(await sees())) return now === me && none();
    let mine;
    try { mine = await tell('new'); } catch (e) { return now === me && trouble('That didn’t work', e.message); }
    if (now !== me) return;
    until(me, late);
    me.show('Show this to your other device', [step(1), say('On your other device, open Drive, tap your picture at the top right and choose “Add a device”. Scan this code with it.'), code(mine.code), letters(mine.letters)],
      [back(), button('Read its code', read, true)]);

    function read() {
      look(me, { n: 2, title: 'Scan the code on the other device', text: 'Point this camera at the code on your other device.', none, left: back(), async use(bytes) {
        const s = await tell('read', bytes);
        if (now !== me) return;
        shut(me);
        until(me, late);
        compare(me, { n: 3, s, text: 'Check your other device. If the letters are different, someone else made the code you scanned and could read your files.',
          no: () => trouble('Nothing was opened', 'The code didn’t come from your other device. Start again, and make sure you scan only your own device.'), yes });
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
    box.append(h('h2', {}, `${HERE} is signed in`), say(`It now has the same key as ${from}. Files will sync once both devices use the same server.`),
      h('div', { class: 'actions end' }, button('Continue', () => box.shut(), true)));
    box.showModal();
  }

  // ---- the device where Drive is open ---------------------------------------------------------------------------------

  /** What the page about the computers, or about the phone, says of this. */
  const section = () => h('div', { class: 'conn' }, h('strong', {}, 'A new device'), h('p', {}, 'Scan a code on each device. You don’t have to enter your key.'),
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
    const late = () => trouble('That took too long', 'This expired after three minutes. No device was added.');
    const none = (why, kind) => { over(); me.show('Camera not available', [say(why || 'You need a camera to scan the code on the new device.'), allow(kind), say('You can also open Drive on the new device with the key from your paper or the Allodial Key app.')], [cancel('Close'), why && button('Try again', again, true)].filter(Boolean)); };
    me.show('Add a device', [say('One moment')], [cancel()]);
    if (!(await sees())) return now === me && none();
    let needs;
    try { needs = await tell('may'); } catch (e) { return now === me && trouble('That’s not possible right now', e.message); }
    if (now !== me) return;
    until(me, late);
    if (needs === 'password') password();
    else if (needs === 'app') app();
    else me.show('Add a device', [say(needs === 'try' ? 'This Drive uses public test words, so anyone can open it.' : `${onPhone ? 'Anyone using this phone while Drive is open can add a device.' : 'Drive opens here without a password, so anyone using this computer can add a device.'} The new device will be able to read and change all your files.`)], [cancel(), button('Continue', read, true)]);

    function password() {
      const field = h('input', { type: 'password', class: 'secret', placeholder: 'Password', 'aria-label': 'Password', autofocus: true, autocomplete: 'current-password' }), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
      const ok = button('Continue', async () => {
        if (!field.value) return field.focus();
        ok.disabled = true;
        hint.textContent = 'One moment';
        try { await tell('may', field.value); field.value = ''; if (now === me) { until(me, late); read(); } } catch (e) { hint.textContent = e.message; ok.disabled = false; field.focus(); field.select(); }
      }, true);
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!ok.disabled) ok.click(); } });
      me.show('Add a device', [say('The new device will be able to read and change all your files. Enter your password to continue.'), field, hint], [cancel(), ok]);
    }
    /** The answer only shows who is here. Nothing in it is used for anything else. */
    function app(earlier = []) {
      const spot = h('div', { class: 'typing' }), put = (...kids) => spot.replaceChildren(...kids);
      put.here = () => spot.isConnected && now === me;
      me.show('Approve in the Allodial Key app', [say('The new device will be able to read and change all your files. Approve it in the app.'), spot], [cancel()]);
      const no = (why) => put(h('p', { class: 'hint', role: 'alert' }, why), button('Try again', () => app()));
      const but = () => (earlier.length ? no('This Allodial Key can’t open the files here.')
        : put(h('p', { class: 'hint', role: 'alert' }, 'Your files here use a different key. Allodial Key can look for it. You may have to confirm on your signing device.'), button('Ask for it', () => app([S.number]))));
      fromApp(put, () => { until(me, late); read(); }, no, but, earlier, true).catch((e) => no(e.message));
    }
    function read() {
      look(me, { n: 1, title: 'Scan the code on the new device', text: 'On the new device, open Drive, choose “I have an Allodial Key”, then “Sign in with another device”. Scan the code it shows.', none, left: cancel(),
        more: 'This only works if Drive on the new device is empty.', async use(bytes) {
          const s = await tell('look', bytes);
          if (now !== me) return;
          shut(me);
          until(me, late);
          compare(me, { n: 2, s, text: 'Check the new device. If the letters are different, your key would go to someone else’s device.',
            no: () => trouble('No device was added', 'The code didn’t come from your new device. Your key wasn’t shared. Start again, and make sure you scan only your own device.'), yes });
        } });
    }
    async function yes() {
      let mine;
      try { mine = await tell('give'); } catch (e) { return now === me && trouble('That didn’t work', e.message); }
      if (now !== me) return;
      until(me, () => me.show('The code expired', [say('If Drive opened on the new device, you’re done.')], [button('Start again', again), button('Done', () => box.shut(), true)]));
      me.show('Show this to the new device', [step(3), say('Scan it with the new device, then check that the letters match.'), code(mine.code), letters(mine.letters), note(FILES)], [button('Done', () => box.shut(), true)]);
    }
  }

  return { add, section, signIn, arrived };
})();
