// Who somebody is in here: a name and a picture, if they want them. Both are in a file in Drive, encrypted like every other,
// so they are the same on all computers. Until then there is a string made from the first key of this Drive, and a drawing made from the string.
'use strict';

const Profile = (() => {
  const text = new TextEncoder(), NAME = 80, PICTURE = 300e3;
  const clean = (o) => {
    const out = { v: 1 }, is = (x, ok) => Array.isArray(x) && x.length === 2 && Number.isSafeInteger(x[0]) && x[0] >= 0 && typeof x[1] === 'string' && ok(x[1]);
    // Each has the time when it was set.
    if (is(o?.name, (s) => s.length <= NAME)) out.name = o.name;
    if (is(o?.picture, (s) => s === '' || (s.length <= PICTURE && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(s)))) out.picture = o.picture;
    if (is(o?.apps, (s) => /^[a-z ]{0,200}$/.test(s))) out.apps = o.apps;
    return out;
  };
  const read = (bytes) => { try { return clean(JSON.parse(new TextDecoder().decode(bytes))); } catch { return clean(); } };
  const write = (o) => text.encode(JSON.stringify(clean(o)));
  const later = (a, b) => (!a || !b ? a || b : a[0] !== b[0] ? (a[0] > b[0] ? a : b) : a[1] > b[1] ? a : b);
  const both = (a, b) => ({ name: later(a.name, b.name), picture: later(a.picture, b.picture), apps: later(a.apps, b.apps) });
  return {
    ending: 'alprofile', NAME, read, write, both,
    blank: () => write({}),
    merge: (base, one, other) => write(both(read(one), read(other))),
    preview: () => ({ title: '', paras: [] }),
    text: (bytes) => read(bytes).name?.[1] || '',
    imports: {}, exports: {},
  };
})();

/** Pieces of land seen from above, with a stone where their borders meet. The same string always gives the same ones. */
function plots(who) {
  const b = who.match(/../g).map((x) => parseInt(x, 16)), hue = (b[0] * 256 + b[1]) % 360, N = 3, STEP = 40 / N;
  const near = (i, k) => (b[(i * 7 + k * 3 + 2) % b.length] / 255 - 0.5) * STEP * 0.62;
  const at = (x, y) => { const i = y * (N + 1) + x, inner = (n) => n > 0 && n < N; return [x * STEP + (inner(x) ? near(i, 0) : 0), y * STEP + (inner(y) ? near(i, 1) : 0)].map((n) => n.toFixed(1)); };
  const parts = [], stones = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = b[(y * N + x + 9) % b.length], h = (hue + [0, 18, 38, 150][k % 4]) % 360, c = `hsl(${h} ${28 + (k >> 2) % 22}% ${34 + (k >> 4) * 2}%)`;
    parts.push(`<path d="M${at(x, y)}L${at(x + 1, y)}L${at(x + 1, y + 1)}L${at(x, y + 1)}Z" fill="${c}" stroke="${c}" stroke-width=".3"/>`);
  }
  for (let y = 1; y < N; y++) for (let x = 1; x < N; x++) { const [cx, cy] = at(x, y); stones.push(`<circle cx="${cx}" cy="${cy}" r="1.7" fill="#fff"/>`); }
  return `<svg viewBox="0 0 40 40" preserveAspectRatio="xMidYMid slice">${parts.join('')}${stones.join('')}</svg>`;
}
/** The bytes as letters that can't be mistaken for each other, the ones that addresses in Bitcoin have. */
function lettersOf(who) {
  let bits = 0n, out = '';
  for (const x of who.match(/../g)) bits = bits << 8n | BigInt(parseInt(x, 16));
  for (let i = BigInt(who.length * 4) - 5n; i >= 0n; i -= 5n) out += 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'[Number(bits >> i & 31n)];
  return out;
}

const Me = (() => {
  let now = {}, owed = {}, seen = '', saving = Promise.resolve(); // `owed` isn't saved yet
  const from = new Map(); // the version of each file that `now` was made from
  const face = h('button', { class: 'me', 'aria-label': 'You', onclick: () => open() });
  const files = () => [...S.files.values()].filter((f) => f.type === 'profile' && !f.side && cur(f) && !cur(f).gone).sort((a, b) => (a.id < b.id ? -1 : 1));
  const string = () => (S.who ? lettersOf(S.who) : ''), short = () => { const s = string(); return s && `${s.slice(0, 6)}…${s.slice(-6)}`; };
  const name = () => now.name?.[1] || '';
  const portrait = () => h('span', { class: 'portrait', ...(now.picture?.[1] ? {} : { html: S.who ? plots(S.who) : '' }) }, now.picture?.[1] ? h('img', { src: now.picture[1], alt: '' }) : null);
  /** The programs that somebody has put first, or the usual ones. */
  const apps = () => (now.apps ? now.apps[1].split(' ') : ['doc', 'sheet', 'deck', 'photos', 'mail', 'calendar']).filter((k, i, all) => OWN.some(([x]) => x === k) && all.indexOf(k) === i);
  /** While somebody drags one it is only shown, and written down when they let go. */
  function setApps(list, soon) { if (soon) { now = { ...now, apps: [now.apps?.[0] || 0, list.join(' ')] }; draw(); } else set('apps', list.join(' ')); }
  function draw() {
    drawOwn();
    face.hidden = !S.who;
    face.replaceChildren(portrait());
    face.title = name() || short();
    face.setAttribute('aria-label', `You, ${name() || short()}`);
    if (popped?.me) popped.me();
  }
  /** Two computers can each have made one before they heard of each other, so all that are there count. */
  async function look() {
    const all = files(), key = `${S.who} ${all.map((f) => `${f.id} ${cur(f).ver || cur(f).t}`).join()}`;
    if (key === seen) return;
    seen = key;
    try {
      const got = await Promise.all(all.map(async (f) => { const v = cur(f); return [f.id, v.ver, Profile.read(await bytesOf(f, v))]; }));
      if (seen !== key) return;
      for (const [id, ver] of got) if (ver) from.set(id, ver);
      now = got.map(([, , p]) => p).reduce(Profile.both, owed);
      draw();
    } catch { if (seen === key) seen = ''; }
  }
  function set(what, value) {
    const its = [Math.max(Date.now(), (now[what]?.[0] || 0) + 1), value];
    now = { ...now, [what]: its };
    owed = { ...owed, [what]: its };
    draw();
    saving = saving.catch(() => {}).then(async () => {
      const f = files()[0], bytes = Profile.write(now), sent = owed;
      if (f) await change([[f, { body: holding(Profile, bytes), size: bytes.length, ver: null, on: f.waiting ? 'mine' : from.get(f.id) ?? cur(f).ver, goesOn: true }]], 'edited'); else await putBeside('profile', 'Profile.alprofile', bytes, null, true);
      if (owed === sent) owed = {};
      seen = ''; await look();
    }).catch((e) => toast(`Your profile isn’t saved. ${e.message}`));
    return saving;
  }
  /** The middle of a picture, small enough to be on every computer at once. */
  async function take(file) {
    try {
      const b = await createImageBitmap(file), k = Math.min(b.width, b.height), c = new OffscreenCanvas(320, 320), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 320, 320); g.imageSmoothingQuality = 'high';
      g.drawImage(b, (b.width - k) / 2, (b.height - k) / 2, k, k, 0, 0, 320, 320); b.close();
      const jpeg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 })).arrayBuffer());
      set('picture', `data:image/jpeg;base64,${btoa(Array.from(jpeg, (x) => String.fromCharCode(x)).join(''))}`);
    } catch { toast('This picture can’t be read'); }
  }
  function open() {
    const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { if (pick.files[0]) take(pick.files[0]); pick.value = ''; } });
    const big = h('button', { class: 'big', 'aria-label': 'Choose a picture', title: 'Choose a picture', onclick: () => pick.click() }), away = h('button', { class: 'quiet', onclick: () => { set('picture', ''); big.focus(); } }, 'Take it away');
    const field = h('input', { type: 'text', value: name(), placeholder: 'Your name, if you want one', 'aria-label': 'Your name', maxlength: Profile.NAME, spellcheck: 'false', autocomplete: 'off' });
    const keep = () => { const s = field.value.trim(); if (s !== name()) set('name', s); };
    field.addEventListener('change', keep);
    field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { keep(); closePopup(); face.focus(); } });
    const line = (text, act, on) => h('button', { role: 'menuitemcheckbox', 'aria-checked': on === undefined ? null : String(!!on()), class: on?.() ? 'on' : null, onclick: (e) => { act(); if (on) { const b = e.currentTarget; b.classList.toggle('on', !!on()); b.setAttribute('aria-checked', String(!!on())); } } }, text);
    const parts = (string().match(/.{1,4}/g) || []).map((s) => h('span', {}, s));
    const box = h('div', { class: 'mine', role: 'dialog', 'aria-label': 'You' }, h('div', { class: 'who' }, big, h('div', { class: 'both' }, h('button', { class: 'quiet', onclick: () => pick.click() }, 'Choose a picture'), away), field),
      h('button', { class: 'string', title: 'Copy it', 'aria-label': 'Copy the string of your key', onclick: async () => { try { await navigator.clipboard.writeText(string()); toast('Copied'); } catch { toast('It can’t be copied here'); } } }, parts),
      h('p', {}, 'This belongs to your Allodial Key, and is the same on each of your computers.'),
      h('div', { class: 'menu' }, line('Dark', darkLight, dark), line('Type $$ for ₿', () => { Coin.on = !Coin.on; }, () => Coin.on), line(Phone ? 'This phone and your key' : 'Computers and your key', () => { closePopup(); go('computers'); }), real && line('Add a device', () => { closePopup(); Device.add(); })), pick);
    popup(face, box);
    popped.me = () => { big.replaceChildren(portrait()); away.hidden = !now.picture?.[1]; };
    popped.me();
    // A name that was typed counts, however this goes away.
    popped.ending = keep;
  }
  return { face, look, draw, name, apps, setApps, get string() { return string(); } };
})();
