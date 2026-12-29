// The first start of the Allodial apps, to click through. Nothing here makes, reads or keeps a key. The words are a public
// example out of the test vectors of BIP39. docs/WELCOME.md says why it goes like this.
'use strict';

const $ = (s) => document.querySelector(s), still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v; // only our own drawings
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
const WORDS = 'ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic'.split(' ');
const FOUR = 'orbit maple window harbor'.split(' ');
const LETTERS = 'allo1qzry9x8gf2tvdw0s3jn54khce6mua7lqpzry9x8gf2tvdw0s3jn54khce6mua7lqpzry9x8gf2tvdw0s3jn54khce6mua7l…';

const LOGO = {
  Drive: '<path d="M6 8.5 20.5 5 23 21.5 7.5 23z" opacity=".28"/><path d="M6 8.5 20.5 5 23 21.5 7.5 23z" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="6" cy="8.5" r="3"/><circle cx="20.5" cy="5" r="3"/><circle cx="23" cy="21.5" r="3"/><circle cx="7.5" cy="23" r="3"/>',
  Messages: '<path d="M4.5 5H23.5V18.5H13L7.5 23.5V18.5H4.5z" opacity=".26"/><path d="M4.5 5H23.5V18.5H13L7.5 23.5V18.5H4.5z" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/><circle cx="4.5" cy="5" r="2.6"/><circle cx="23.5" cy="5" r="2.6"/><circle cx="23.5" cy="18.5" r="2.6"/><circle cx="7.5" cy="23.5" r="2.6"/>',
};

/** What the key gives away about itself, which is what its drawing is made of. This one is made up. */
const MARK = KeyMark.read('5b1fd23a7be09c44617a9c02d3e84f16');
/** Whoever is busy with their key is with Allodial Key, and the app comes back afterwards. */
const OF_THE_KEY = new Set(['one', 'web', 'where', 'signer', 'words', 'prove', 'have', 'ask', 'connect', 'typed', 'unsure', 'nowhere', 'password']);

let at = {}, fresh = WORDS, timers = [];
const phone = () => document.body.dataset.size === 'phone', here = () => (phone() ? 'phone' : 'computer');
const later = (f, ms) => timers.push(setTimeout(f, still() ? 0 : ms));

// ---- what every page is made of --------------------------------------------------------------------------------------

/** `today` says to whoever looks at this how far it is from what there is. */
function show(name, today, ...kids) {
  timers.forEach(clearTimeout); timers = [];
  over();
  at.page = name;
  const card = $('.card');
  card.className = 'card';
  card.replaceChildren(...kids.flat().filter(Boolean));
  card.scrollTop = 0;
  $('#state').textContent = today;
  $('#fill').hidden = true;
  const own = OF_THE_KEY.has(name), brand = own ? 'Allodial Key' : `Allodial ${at.app}`;
  $('#app').classList.toggle('key', own);
  if ($('.brand').textContent !== brand) {
    $('.brand').innerHTML = own ? KeyMark.sign() : `<svg viewBox="0 0 28 28" aria-hidden="true"><g fill="var(--accent)">${LOGO[at.app]}</g></svg>`;
    $('.brand').append(brand);
    if (!still()) $('.brand').animate([{ opacity: 0 }, { opacity: 1 }], 320);
  }
  const kept = $('.kept');
  kept.hidden = !at.invited;
  kept.textContent = 'Invitation kept';
  if (!still()) card.animate([{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
  card.querySelector('h1')?.setAttribute('tabindex', '-1');
  card.querySelector('h1')?.focus({ preventScroll: true });
}
const p = (...t) => h('p', {}, t), note = (...t) => h('p', { class: 'note' }, t), h1 = (t) => h('h1', {}, t);
const way = (title, more, to) => h('button', { class: 'way', onclick: to }, h('strong', {}, title), more && h('span', {}, more));
const ways = (...w) => h('div', { class: 'ways' }, w);
const quiet = (t, to) => h('button', { class: 'quiet', onclick: to }, t), solid = (t, to) => h('button', { class: 'solid', onclick: to }, t);
const back = (to) => quiet('Back', to), actions = (...a) => h('div', { class: 'actions' }, a);
const link = (t, to) => h('button', { class: 'link', onclick: to }, t);

const BUILT = 'Built.', AS_NOW = 'As it is today.', WORDING = 'Built today in another form. This changes words and order only.', NEW = 'New. The suite can build this by itself.',
  KEY = 'Not possible yet. It needs a change in the Allodial Key project first.';

/** The land with its corner stones. `list` has twelve words, or fewer while somebody types them. */
function land({ list, now = -1, small, whole, tap }) {
  const corners = KeyMark.land(MARK).corners.map(([x, y], i) => [[22, 376, 380, 22][i] + (x - [17, 83, 84, 16][i]) * 1.5, [22, 20, 270, 272][i] + (y - [19, 17, 83, 82][i]) * 1.5]), order = [0, 1, 3, 2]; // the third group of words is at the bottom left
  const d = corners.map((c) => c.join(' ')), stone = ([x, y], cls) => `<circle class="${cls}" cx="${x}" cy="${y}" r="10"/>`;
  const box = h('div', { class: `land${small ? ' small' : ''}` });
  box.innerHTML = `<svg viewBox="0 0 400 290" aria-hidden="true"><path class="ground" d="M${d.join(' ')}z"/><path class="rest" d="M${d.join(' ')}z"/>`
    + d.map((a, i) => `<path class="side" pathLength="1" d="M${a} ${d[(i + 1) % 4]}"/>`).join('')
    + corners.map((c) => stone(c, 'spot') + stone(c, 'stone')).join('') + '</svg>';
  const stones = [...box.querySelectorAll('.stone')], sides = [...box.querySelectorAll('.side')];
  box.set = (n) => {
    const is = [0, 0, 0, 0];
    for (let g = 0; g < 4; g++) if (g < n) is[order[g]] = 1;
    stones.forEach((s, i) => s.classList.toggle('is', !!is[i]));
    sides.forEach((s, i) => s.classList.toggle('is', !!(is[i] && is[(i + 1) % 4])));
    box.classList.toggle('whole', n > 3);
  };
  if (list) {
    box.append(h('ol', {}, [0, 1, 2, 3].map((g) => h('li', {}, [0, 1, 2].map((k) => {
      const i = g * 3 + k, w = list[i] || '', kids = [h('i', {}, `${i + 1}`), h('b', {}, w)];
      return tap && w && i !== now ? h('button', { 'aria-label': `Word ${i + 1}, ${w}. Change it`, onclick: () => tap(i) }, kids) : h('span', { class: i === now ? 'now' : '' }, kids);
    })))));
  }
  if (whole) [1, 2, 3, 4].forEach((n) => setTimeout(() => box.set(n), still() ? 0 : 120 + n * 170)); // its page isn't there yet
  return box;
}

/** A page with one drawing. It stands beside the words on a computer and above them on a phone. */
function scene(name, today, drawing, ...kids) {
  show(name, today, h('div', { class: 'draw' }, drawing), h('div', { class: 'says' }, kids.flat().filter(Boolean)));
  $('.card').classList.add('scene');
}
const opened = (app) => KeyMark.opened(MARK, APPS[app.toLowerCase()].svg);

// ---- the start of Drive ----------------------------------------------------------------------------------------------

const TRY = () => note('This is an early version that nobody outside the project has reviewed, so keep another copy of what you put in. You can also ', link('look around', () => {}), ' with test words that everybody knows.');

function start() {
  if (at.app === 'Messages') return hello();
  if (at.found) return found();
  show('start', BUILT, h1('Your files, and only yours'),
    p('You don’t sign up with anybody here. One key of your own opens every Allodial app.'),
    ways(way('I’ve used an Allodial app before', 'On this or any other device. Use the same key', have), way('This is my first one', 'Get your Allodial Key. Have a pen and paper ready', one)), TRY());
}
function found() {
  scene('opens', NEW, opened(at.app), h1('Your Allodial Key opens this too'), p(`It’s on this ${here()} already, in Allodial ${other()}. ${at.app} gets its own part of it, and you don’t type it again.`),
    actions(quiet('Use another key', () => { at.found = false; at.invited ? keyFor() : start(); }), solid(`Open ${at.app}`, allow)));
}
const other = () => (at.app === 'Drive' ? 'Messages' : 'Drive');

const PLAN = 'New, and only here. The apps still have the first version.';
/** What an account is today, and what takes its place. */
function one() {
  scene('one', PLAN, Draw.login(), h1('An account you own'), p('When you sign in with an email, a company keeps the account. It can reset it, lock it or close it.'),
    p('An Allodial Key is yours. No company gives it to you, and none can take it away. You sign in with it, and nobody stands in between.'), actions(back(at.invited ? keyFor : start), solid('Next', web)));
}
/** The sites could take it and don't yet, so they have an outline and the apps have light. */
function web() {
  const small = phone() && $('#app').clientHeight <= 790;
  scene('web', PLAN, Draw.sites(APPS, small ? 2 : 3), h1('One key for any website'), p('Any website can accept it in place of an email and a password, and doesn’t have to ask us. Each one gets a different key from you, so the keys don’t tell them that you’re the same person.'),
    p('Today it opens the Allodial apps. Other websites have to add it first, and none has yet.'), actions(back(one), solid('Next', where)));
  $('.card').classList.add('webbed');
}
function where() {
  scene('where', PLAN, KeyMark.sheet(), h1('Your key is 12 words'), h('p', { class: 'strong' }, 'You write them on paper, and nobody can reset them.'), p('If you lose the paper and your devices, what the key opens is lost too. We can’t bring it back either.'),
    h('p', { class: 'ask' }, 'Where do you want to make it?'),
    ways(way(`On this ${here()}`, 'The simple way, with a pen and paper', words), way('On a signing device', 'Separate hardware that’s never on the internet', signer)),
    note(`What has to stay safe for many years needs a key that was made on a signing device. One that was made on a ${here()} has been there, and typing it into a device later doesn’t change that.`),
    actions(back(web), phone() && h('button', { class: 'quiet later', onclick: () => advanced(where) }, 'Advanced')));
}
/** The moment in which somebody gets their key. The points become the words, because the words are the key. */
function words() {
  const l = land({ list: fresh });
  scene('words', PLAN, l, h1('These 12 words are your key'),
    p('They don’t unlock it. They are it. Whoever has these words has your key, on any phone or computer, and it works even if we’re gone.'),
    p('Write them on paper and put “Allodial Key” at the top. Take no photo and make no file of them.'),
    note(`They were picked at random on this ${here()} just now. There are about 340 trillion trillion trillion such keys, so nobody guesses yours.`),
    actions(back(where), solid('My key is on paper', prove)));
  $('.card').classList.add('given');
  const says = $('.says');
  if (at.seen) return [1, 2, 3, 4].forEach((n) => later(() => l.set(n), 60 + n * 110));
  at.seen = true;
  if (!still()) says.classList.add('waits');
  requestAnimationFrame(() => Draw.become(l, () => { says.classList.remove('waits'); navigator.vibrate?.(18); }));
}
function signer() {
  const what = 'It is a small piece of hardware with its own screen and buttons, used for nothing else. Your key shows up there and nowhere else, so a program that takes over your ';
  if (phone()) return show('signer', 'For Drive this works today, by way of a computer with Drive open. Preparing a device without a computer needs the Allodial Key project.', h1('What a signing device is'), p(what, 'phone never sees it. You can make one from a small board that anybody can buy.'), p('It’s for what has to stay safe for many years. It’s also as new as this, and the project doesn’t recommend it for a key that matters yet.'),
    p('You prepare it once on a computer, with the Allodial Key app. After that you can add this phone from there, and you don’t type your key on either.'),
    actions(back(where), at.app === 'Drive' ? solid('It’s ready', have) : solid('It’s ready', connect)));
  show('signer', WORDING, h1('What a signing device is'), p(what, 'computer never sees it. You can make one from a small board that anybody can buy.'), p('It’s for what has to stay safe for many years. It’s also as new as this, and the project doesn’t recommend it for a key that matters yet.'),
    p('The Allodial Key app on this computer prepares the board and leads you through writing your key down. Come back here when it’s done.'),
    actions(back(where), solid('It’s ready', ask)));
}

// ---- making a key ------------------------------------------------------------------------------------------------------

/** Three of the words, and others each time somebody has looked at them again. */
function prove() {
  const last = at.asked || [], left = Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => !last.includes(n));
  const ask = at.asked = Array.from({ length: 3 }, () => left.splice(Math.floor(Math.random() * left.length), 1)[0]).sort((a, b) => a - b);
  const right = () => ask.map((n) => fresh[n - 1]), hint = h('p', { class: 'hint', 'aria-live': 'polite' }), go = () => (phone() ? keep() : password());
  const text = p(`Look at your paper and type word ${ask[0]}, word ${ask[1]} and word ${ask[2]}. After that the app forgets your key, and nobody can show it to you again.`);
  const wrong = (w, n) => { hint.className = 'hint bad'; hint.textContent = w ? `“${w}” isn’t word ${n}. Look at your paper, or go back to the words.` : `Word ${n} is missing.`; };
  if (phone()) {
    const pad = KeyWords.pad(ask), look = () => { const l = pad.list(), i = l.findIndex((w, k) => w && w !== right()[k]); if (i >= 0) { wrong(l[i], ask[i]); pad.wrong(i); } else { hint.textContent = ''; if (l.every(Boolean)) later(go, 450); } };
    show('prove', BUILT + ' New is that it goes on by itself after the third word.', h1('Type three words of your key'), text, hint, pad, actions(back(words)));
    pad.addEventListener('input', look);
    $('#fill').onclick = () => { pad.value = right().join(' '); look(); };
  } else {
    const f = KeyWords.fields(ask), all = [...f.querySelectorAll('input')];
    show('prove', BUILT, h1('Type three words of your key'), text, f, hint, actions(back(words), solid('Continue', () => { const i = all.findIndex((e, k) => e.value.trim().toLowerCase() !== right()[k]); if (i < 0) return go(); wrong(all[i].value, ask[i]); all[i].focus(); })));
    $('#fill').onclick = () => all.forEach((e, k) => { e.value = right()[k]; });
  }
  $('#fill').hidden = false;
}
function password() {
  show('password', AS_NOW, h1('Choose a password'), p('It opens Drive in this browser from now on, so you don’t type your key each time. If you forget it, your key still opens everything.'),
    h('input', { class: 'field', type: 'password', placeholder: 'Password', 'aria-label': 'Password' }), h('input', { class: 'field', type: 'password', placeholder: 'The same again', 'aria-label': 'The same again' }),
    note('At least 12 characters. A few words that nobody would guess are good.'), actions(back(words), solid('Continue', keep)));
}
function keep() {
  const alone = at.app === 'Drive' && phone();
  scene('keep', PLAN, [opened(at.app), h('div', { class: 'of' }, 'This drawing comes from your key. Every Allodial app shows it.')], h1(`Your key now opens ${at.app}`), Draw.why(at.app === 'Messages' ? [
    ['number', 'No phone number and no email.', 'So nobody gets your account by taking over your number.'],
    ['sealed', 'Only the two of you can read it.', 'The server passes your messages on and can’t open them.'],
    ['apart', 'Everybody you write to gets a different key.', 'There’s no list of users in which somebody could look you up.'],
  ] : [
    ['reset', 'No email and no reset.', 'So nobody gets your files by resetting your password.'],
    ['file', 'Your files are locked with your key.', 'Whoever stores them can’t open them.'],
    ['paper', 'Nobody can take the key from you.', 'If a server stops storing your files, you still have your key and your own copies.'],
  ]), p('Your key is only on your paper now, and not with us. Keep it with what you can’t replace. We never ask you for it.'),
    alone && note('For now your files are only on this phone. Your key doesn’t bring them back, so keep another copy of them.'),
    at.app === 'Messages' && note('If you lose this phone, your key brings back your contacts for up to 90 days. Your messages are only on this phone.'),
    h('p', {}, link('Try your key in a made-up shop', shop)), actions(solid(`Open ${at.app}`, at.app === 'Messages' ? compare : done)));
  $('.card').classList.add('gives');
}
/** Somebody who has done it once knows what it is. It's nobody's shop, and it says so. */
function shop(signed) {
  const inn = signed === true, box = h('div', { class: 'shop' }, h('div', { class: 'top' }, h('b', {}, 'A made-up shop'), h('span', {}, inn ? 'You’re signed in' : 'Sign in')),
    inn ? h('div', { class: 'mid' }, h('p', {}, 'Welcome. The shop knows you as'), h('code', {}, '7c1e 09ab f3d2 58e0'), h('p', {}, 'That’s a key for this shop alone.')) : h('div', { class: 'mid' }, h('p', {}, 'No email and no password needed'), h('button', { class: 'withkey', onclick: () => shop(true), html: `<svg viewBox="0 0 96 96" aria-hidden="true">${Draw.LOGO}</svg>Continue with your Allodial Key` })));
  scene('shop', 'New, and a page that nobody has to open. An idea for later.', box, h1(inn ? 'That was all' : 'This is how a website could do it'), inn ? p('You got in without an account at a company. The shop has no name, no email and no password of yours that it could lose.') : p('This shop is only an example, and no real one takes your key yet. Press the button.'),
    inn && note('A real website would get a different key from you, and you’d be asked before it gets one.'), actions(inn ? solid(`Open ${at.app}`, at.app === 'Messages' ? compare : done) : back(keep)));
}
function done() { show('done', 'The end of this way. Choose another one at the top.', land({ small: true, whole: true }), h1(`${at.app} is open`), p('The rest is as it is now.')); }

// ---- typing the words --------------------------------------------------------------------------------------------------

/** The pages for whoever wants it otherwise. Nobody has to come here. */
function advanced(to) {
  const pick = (a, b) => h('button', { class: 'way', role: 'radio', 'aria-checked': String((at.part || 'keep') === a), onclick: () => { at.part = a; advanced(to); } }, h('strong', {}, b[0]), h('span', {}, b[1]));
  show('advanced', NEW, h1(`${other()} and this key`), h('div', { class: 'ways', role: 'radiogroup' }, pick('keep', [`Keep a part for ${other()}`, 'If you install it, it opens with this key, and you don’t type it. This is how it is if you choose nothing']),
    pick('none', ['Keep nothing', `${other()} asks for your key. This app then has nothing with which one could act there`]), pick('other', [`Another key for ${other()}`, 'Nobody can tell that the two belong to one person. You have a second paper to look after'])),
    note('You can change this in the settings.'), actions(solid('Done', to)));
}

/** On a phone the letters belong to the app, so no other keyboard gets to see the words. Only a letter that can still lead to a word can be
 *  pressed. */
function typing({ name, today, title, text, left, then }) {
  const words = Array(12).fill('');
  let i = 0, cur = '', spot = null;
  const hint = h('p', { class: 'hint', 'aria-live': 'polite' }), offers = h('div', { class: 'offers' }), field = h('input', { class: 'real', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'The next word' });
  const keys = h('div', { class: 'keys' }), go = solid(at.app === 'Drive' ? 'Open Drive' : 'Continue', () => then(words)), low = actions(left, go);
  const can = (s) => LIST.filter((w) => w.startsWith(s));
  const take = (w) => { words[i] = w; cur = ''; i = words.findIndex((x) => !x); draw(); };
  const press = (c) => {
    if (i < 0) return;
    if (c === 'back') { if (cur) cur = cur.slice(0, -1); else if (i > 0) { i--; cur = words[i].slice(0, -1); words[i] = ''; } return draw(); }
    if (c === 'done') { const o = can(cur); if (cur && (o.length === 1 || o[0] === cur)) take(o[0]); return; }
    if (can(cur + c).length) { cur += c; const o = can(cur); if (o.length === 1 && o[0] === cur) return take(cur); draw(); }
  };
  function draw() {
    const shown = words.slice(); if (i >= 0) shown[i] = cur;
    const n = [0, 1, 2, 3].filter((g) => words.slice(g * 3, g * 3 + 3).every(Boolean)).length;
    const l = land({ list: shown, now: i, tap: (k) => { cur = ''; words[k] = ''; i = k; draw(); } });
    l.set(spot ? spot.n : 0); l.n = n;
    if (spot) spot.replaceWith(l);
    spot = l;
    const all = words.every(Boolean), right = all;
    const settle = () => l.set(n);
    if (still()) settle(); else requestAnimationFrame(() => requestAnimationFrame(settle));
    const o = cur ? can(cur).slice(0, 3) : [];
    offers.replaceChildren(...[0, 1, 2].map((k) => h('button', { tabindex: o[k] ? null : -1, onclick: () => take(o[k]) }, o[k] || '')));
    keys.replaceChildren(...['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((r, y) => h('div', {}, [...r].map((c) => h('button', { 'data-key': c, disabled: i < 0 || !can(cur + c).length, onclick: () => press(c) }, c)), y === 2 && h('button', { class: 'wide', 'aria-label': 'Delete', onclick: () => press('back') }, 'Del'))));
    keys.hidden = !phone() || all; offers.hidden = all;
    go.disabled = !right;
    hint.textContent = all ? 'That’s all of them.' : 'The first letters and a space are enough.';
    hint.hidden = !all && phone();
    if (!phone()) field.focus({ preventScroll: true });
  }
  field.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
    if (/^[a-zA-Z]$/.test(e.key)) press(e.key.toLowerCase());
    else if (e.key === 'Backspace') press('back');
    else if (e.key === ' ' || e.key === 'Enter') { if (e.key === 'Enter' && !go.disabled) return go.click(); press('done'); }
    e.preventDefault();
  });
  show(name, today, h1(title), p(text));
  const card = $('.card');
  card.classList.add('typing');
  spot = h('div'); spot.n = 0; card.append(spot, hint, offers, keys, field, low);
  draw();
  const fill = $('#fill');
  fill.hidden = false;
  fill.onclick = () => { const list = WORDS; const one = () => { if (i < 0 || !field.isConnected) return; take(list[i]); timers.push(setTimeout(one, 170)); }; one(); };
}

// ---- having a key ------------------------------------------------------------------------------------------------------

const from = () => (at.invited ? keyFor() : start());
function have() {
  const m = at.app === 'Messages', c = !phone();
  show('have', phone() ? 'The signing device needs the Allodial Key project. The rest is built, but Messages has no codes.' : BUILT, h1('Where is your key?'),
    ways(way(c ? 'In the Allodial Key app, or on a signing device' : 'On a signing device', c ? `The app on this computer asks if ${at.app} may open` : 'You don’t type your key', c ? ask : connect),
      !m && way('In Drive on another device', 'Each of the two reads a code from the other', codes),
      way('On paper', 'Type your key, which is 12 or 24 words', typed), way('I’m not sure', 'What to look for', unsure)), actions(back(from)));
}
function ask() {
  show('ask', AS_NOW, h1('Say yes in the Allodial Key app'), p('It asks if Allodial Suite may open here. If your key is on a signing device, plug it in when the app asks for it. Your key stays where it is.'),
    h('div', { class: 'waiting' }, 'Waiting for your key'), actions(back(have), quiet('Pretend that it said yes', done)));
}
function connect() {
  show('connect', KEY, h1('Connect your signing device'), p(`The Allodial Key app opens and asks if ${at.app} may use your key. Plug the device into this phone when the app asks for it. If it has a camera, the two can read codes from each other instead.`),
    p('You see the question on the device too, and you say yes there.'), note('Never type the key of a signing device into a phone.'),
    actions(back(have), solid('Open Allodial Key', at.app === 'Drive' ? done : compare)));
}
function codes() {
  show('codes', AS_NOW, h1('Show this to your other device'), p('Open Drive there, press your picture at the top right and choose “Add a device”. Hold this code in front of its camera.'),
    h('div', { class: 'code', html: code() }), h('p', { class: 'letters' }, 'q7f2 kx9m'), note('The other one shows letters too. They have to be the same as these.'), actions(back(have), solid('Read its code', done)));
}
function typed() {
  typing({ name: 'typed', today: phone() ? 'Built.' : 'Built, with a plain field.', title: 'Type your key', left: back(have), then: nothing,
    text: phone() ? 'These letters belong to the app, so no other app sees your key. If it was made on a signing device, connect that and leave the key on paper.' : 'If it was made on a signing device, use the Allodial Key app and leave the key on paper.' });
}
/** Whoever typed their words sees by the drawing if they are the right ones. */
function nothing() {
  scene('opens', PLAN, opened(at.app), h1('Your Allodial Key opens this too'), p('Is this the drawing that you know from your other apps? If it’s another one, you typed another key.'),
    at.app === 'Drive' && note('There are no files here yet. For now each phone and computer keeps its own.'), actions(quiet('Try another key', start), solid(`Open ${at.app}`, at.app === 'Messages' ? compare : done)));
}
function unsure() {
  show('unsure', BUILT, h1('What to look for'), p('A sheet of paper with 12 or 24 words in a row, or a small device with a screen.'), p('Or an Allodial app that still opens, on any phone or computer that you’ve used. It can let this one in.'),
    ways(way('I found something', null, have), way('There is nothing anywhere', null, nowhere)), actions(back(have)));
}
function nowhere() {
  show('nowhere', BUILT, land({ small: true }), h1('Then nobody can bring it back'), p('What that key opened stays closed. We can’t open it either, and anybody who says they can is lying to you.'), p('You can make a new key. It starts with nothing in it.'),
    actions(back(unsure), solid('Make a new key', one)));
}

// ---- from one app to the next ------------------------------------------------------------------------------------------

function allow() {
  const [asks, gives] = [at.app, other()];
  at.app = gives;
  show('allow', NEW, h1(`Let ${asks} use your key?`),
    p(asks === 'Messages' ? 'It gets its own part of your key. With that it can write and answer as you in Messages. It can’t open your files.' : 'It gets its own part of your key. With that it can open and change your files in Drive. It can’t read your messages.'),
    p('The 12 words aren’t on this phone, and nobody has to type them.'), actions(quiet('Not now', () => { at.app = asks; from(); }), solid('Allow', finger)));
  function finger() {
    $('#over').className = 'is';
    $('#over').replaceChildren(h('div', {}, h('strong', {}, 'Allodial ' + gives), h('p', {}, `Give ${asks} its part of your key`), h('button', { class: 'finger', 'aria-label': 'Touch the sensor', onclick: () => { at.app = asks; asks === 'Messages' ? (at.invited ? names() : done()) : nothing(); },
      html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6 17c1-2 1-4 1-5a5 5 0 0 1 10 0c0 3 0 5-1 8M12 12c0 4-.5 6-2 9M4 13c0-6 3-9 8-9s8 3 8 8c0 2 0 3-.3 5"/></svg>' })));
    $('#over .finger').focus();
  }
}
function over() { $('#over').className = ''; $('#over').replaceChildren(); }
function stranger() {
  at.app = 'Drive';
  show('stranger', NEW, h1('Another app asked for your key'), p('It calls itself “Allodial Notes”, and it isn’t from the maker of this app. It got nothing.'), p('If you don’t know where it came from, remove it. Don’t type your key into it.'), actions(solid('Close', done)));
}
function two() {
  show('two', 'New. Drive can’t go over to other words yet, and that part of the engine has to be built first.', h1('There are two keys on this phone'), p('Drive and Messages each use one of their own, so you have two papers to look after.'),
    p('Drive can move to the key of Messages and take your files along. Then you only need that one paper. It doesn’t go the other way, because your contacts know you by the key of Messages.'), actions(quiet('Keep both', done), solid('Use one key', done)));
}

// ---- Messages ------------------------------------------------------------------------------------------------------------

function hello() {
  show('hello', BUILT, h1('Messages that only the two of you can read'), p('You don’t sign up with anybody here, and nobody needs your phone number. One key of your own opens every Allodial app.'),
    ways(way('Somebody invited me', 'Scan their code, or paste what they sent', bringIn), way('I’ve used Messages before', 'Your contacts come back with your key', before), way('I want to invite somebody', 'You need the code of a server for that', bringIn)),
    note('This is an early version that nobody outside the project has reviewed. You can also ', link('look around', () => {}), ' with test words.'));
}
function bringIn() {
  show('bringIn', BUILT, h1('Bring in the invitation'), ways(way('Scan it', 'If you’re together, it’s on their phone', names), way('Paste it', 'Copy the whole message that they sent you', names)), actions(back(hello)));
}
function keyFor() {
  at.invited = true;
  const text = 'Take your time. The invitation waits here, also if you close the app.';
  if (at.found) return show('keyFor', NEW, h1('All you need now is a key'), p(text), ways(way('Use the key from Allodial Drive', 'It’s on this phone, and you don’t type it again', allow), way('Use another key', null, have)), actions(back(names)));
  show('keyFor', NEW, h1('All you need now is a key'), p(text), ways(way('I’ve used an Allodial app before', 'On this or any other device. Use the same key', have), way('This is my first one', 'Get your Allodial Key. Have a pen and paper ready', one)), actions(back(names)));
}
/** The server has an address book for this key already, so there is or was another phone. */
function before() {
  show('before', BUILT, h1('You’ve used Messages with this key'), p('Your contacts are kept for it, and they can come to this phone. One phone at a time can use Messages, so the other one stops.'),
    p(at.invited ? 'Your invitation is answered right after.' : 'The messages themselves stay on the other phone.'), actions(back(from), solid('Move to this phone', moved)));
}
function moved() { show('moved', AS_NOW, h1('When did you last have the other phone?'), p('If somebody else may have it, say how many days ago you lost it. Your contacts then come back as they were before that. If you still have it, leave this empty.'), h('input', { class: 'field', inputmode: 'numeric', placeholder: 'Days since then', 'aria-label': 'Days since then' }), actions(back(before), solid('Bring my contacts here', done))); }
function names() {
  const mark = h('button', { class: 'tick', role: 'switch', 'aria-checked': 'false', onclick: () => mark.setAttribute('aria-checked', mark.getAttribute('aria-checked') !== 'true') }, h('span', {}, h('strong', {}, 'I scanned it on their phone'), h('small', {}, 'Leave this off if they sent it to you.')), h('i'));
  show('names', BUILT, h1('Your invitation is here'), p('It’s safe on this phone and good for 14 days from when it was made. Who are the two of you?'), h('input', { class: 'field', placeholder: 'Your name', 'aria-label': 'Your name', value: 'Ana' }),
    h('input', { class: 'field', placeholder: 'Who invited you?', 'aria-label': 'Who invited you?', value: 'Ben' }), note('The person you write with sees your name. The server sees neither.'), mark, actions(back(bringIn), solid('Next', keyFor)));
}
function compare() {
  at.invited = false;
  const who = at.who || 'Ben';
  show('compare', 'Built. The words are new.', h1(`Call ${who} and compare`), p(`Read these four words to each other. If ${who} has the same ones, your two phones are connected and nobody is in between.`),
    h('div', { class: 'four' }, FOUR.map((w) => h('b', {}, w))), note('They’re made from the connection itself. They aren’t your key, so it does no harm if somebody hears them.'),
    actions(quiet('They’re different', apart), solid('They’re the same', () => show('connected', AS_NOW, h1(`You and ${who} are connected`), p('Nobody is in between. Write something.')))));
}
function apart() {
  show('apart', AS_NOW, h1('Somebody is in between'), p('They can read along and change what you write. Delete this contact, and add each other again when you’re together.'), actions(back(compare), solid('Delete contact', hello)));
}
function inviter() {
  Object.assign(at, { app: 'Messages', who: 'Ana' });
  show('inviter', BUILT, h1('Send this to Ana'), p('Use any app you like. Whoever gets to read it first could answer in Ana’s place, so you compare four words afterwards.'),
    h('div', { class: 'letter' }, 'I’d like to write with you on Allodial Messages, where only the two of us can read along. In the app, choose “Somebody invited me” and paste this whole message. It works once, for 14 days.', h('small', {}, LETTERS)),
    actions(quiet('We’re together', () => {}), solid('Send', waits)));
}
function waits() {
  show('waits', AS_NOW, h1('Waiting for Ana'), p('Ana may need some time, because a first key is written down on paper. You can leave this page. Once Ana has answered, you compare four words.'), note('The invitation is good until January 12.'), actions(quiet('Take it back', inviter), solid('Pretend Ana answered', compare)));
}

// ---- a month later -------------------------------------------------------------------------------------------------------

function month() {
  show('month', NEW, h1('Do you know where your paper is?'), p('It’s been a month since you made your key. Go and look at the paper. You don’t have to type anything.'), ways(way('Yes, I’m looking at it', 'Drive asks again in a year', done), way('I can’t find it', null, stillTime)), actions(quiet('Ask me tomorrow', done)));
}
function stillTime() {
  show('stillTime', 'New. Drive can’t go over to other words yet, and that part of the engine has to be built first.', h1('You still have time'), p('Drive is open here, so nothing is lost. Make a new key now, and Drive takes your files over to it.'),
    p('If you find the old paper later, destroy it. It still opens what somebody may have copied before.'), actions(quiet('Look once more', month), solid('Make a new key', words)));
}

/** Something that looks like a code. It can't be read. */
function code() {
  const N = 33; let s = 7, out = '';
  const eye = (x, y) => [[0, 0], [N - 7, 0], [0, N - 7]].some(([a, b]) => x >= a - 1 && x <= a + 7 && y >= b - 1 && y <= b + 7);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { s = Math.imul(s, 1103515245) + 12345 & 0x7fffffff; if (!eye(x, y) && s >> 16 & 1) out += `M${x} ${y}h1v1h-1z`; }
  for (const [a, b] of [[0, 0], [N - 7, 0], [0, N - 7]]) out += `M${a} ${b}h7v7h-7zM${a + 1} ${b + 1}v5h5v-5zM${a + 2} ${b + 2}h3v3h-3z`;
  return `<svg viewBox="0 0 ${N} ${N}" role="img" aria-label="A code for the camera"><path fill="#0d0d0d" fill-rule="evenodd" d="${out}"/></svg>`;
}

// ---- where to begin --------------------------------------------------------------------------------------------------------

const FROM = {
  new: ['No key yet, in Drive', 'Drive', start], found: ['Messages is on this phone already', 'Drive', start, { found: true }, 'phone'], have: ['A key somewhere else', 'Drive', have],
  signer: ['A signing device', 'Drive', () => (phone() ? connect() : ask())], paper: ['Words on paper', 'Drive', typed],
  invited: ['Invited to Messages, no key yet', 'Messages', hello, {}, 'phone'], both: ['Invited to Messages, with Drive here', 'Messages', hello, { found: true }, 'phone'],
  before: ['Messages was on another phone', 'Messages', before, {}, 'phone'],
  key: ['The first key, in Messages', 'Messages', keyFor, {}, 'phone'],
  inviter: ['The one who invites', 'Messages', inviter, {}, 'phone'], stranger: ['A false app asks for the key', 'Drive', stranger, {}, 'phone'], two: ['Two keys on one phone', 'Drive', two, {}, 'phone'], month: ['A month later', 'Drive', month],
};
const PAGES = { one, web, where, words, signer, shop, prove, advanced: () => advanced(where), password, keep, have, connect, codes, nothing, unsure, nowhere, allow, bringIn, keyFor, before, moved, names, compare, apart, waits, stillTime };
function begin(key, size) {
  const [, app, to, more, only] = FROM[key];
  document.body.dataset.size = only || size || document.body.dataset.size;
  at = { key, app, ...more };
  fresh = WORDS;
  $('#from').value = key;
  document.querySelectorAll('#size button').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.size === document.body.dataset.size); b.disabled = !!only && b.dataset.size !== only; });
  to();
}
for (const [k, v] of Object.entries(FROM)) $('#from').append(h('option', { value: k }, v[0]));
$('#from').onchange = (e) => begin(e.target.value);
$('#size').onclick = (e) => { const b = e.target.closest('button'); if (b) begin(at.key, b.dataset.size); };
function hash() {
  const q = new URLSearchParams(location.hash.slice(1));
  begin(FROM[q.get('from')] ? q.get('from') : 'new', q.get('size') || (innerWidth < 760 ? 'phone' : 'computer'));
  if (q.get('invited')) at.invited = true;
  if (PAGES[q.get('page')]) PAGES[q.get('page')]();
}
addEventListener('hashchange', hash);
hash();
