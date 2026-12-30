// What people see of a meeting: the page before it, waiting, the faces, and what can be done there.
'use strict';

const Meeting = (() => {
  const ICON = {
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21', mute: 'M9 9v2a3 3 0 0 0 4.800 2.400M15 10.500V6a3 3 0 0 0-5.700-1.300M5.500 11a6.500 6.500 0 0 0 10.300 5.300M18.500 11a6.500 6.500 0 0 1-.6 2.700M12 17.500V21M4 3l16 18',
    cam: 'M4.500 6.500h9a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM15.500 10.500l6-3.500v10l-6-3.500', blind: 'M9.500 6.500h4a2 2 0 0 1 2 2v4M15.500 15.700a2 2 0 0 1-2 1.800h-9a2 2 0 0 1-2-2v-7a2 2 0 0 1 1.700-2M15.500 10.500l6-3.500v10l-3-1.700M4 3l15 18',
    screen: 'M4 4.500h16a1.500 1.500 0 0 1 1.500 1.500v9.500a1.500 1.500 0 0 1-1.500 1.500H4a1.500 1.500 0 0 1-1.500-1.500V6A1.500 1.500 0 0 1 4 4.500zM12 13.500v-6M9 10l3-3 3 3M8.500 20.500h7',
    hand: 'M8 12.500V5.700a1.400 1.400 0 0 1 2.800 0V11M10.800 11V4.400a1.400 1.400 0 0 1 2.800 0V11M13.600 11V5.700a1.400 1.400 0 0 1 2.800 0V13M16.400 9.500a1.400 1.400 0 0 1 2.800 0V15c0 3.600-2.600 6-6 6-3 0-4.600-1.400-6-4l-2.400-4.300c-.8-1.500 1-2.700 2.100-1.500L8 12.500',
    chat: 'M5 4.500h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4.500 3.700v-3.700H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', people: 'M9 11.200a3.400 3.400 0 1 0 0-6.800 3.400 3.400 0 0 0 0 6.800zM2.800 19.500c.3-3.500 2.800-5.500 6.200-5.500s5.900 2 6.200 5.500M15.800 4.800a3.400 3.400 0 0 1 0 6M17.600 14.300c2.100.7 3.400 2.500 3.600 5.200',
    leave: 'M3.500 14.700c-.8-1.900-.5-3.500 1-4.500 4.400-2.900 10.600-2.900 15 0 1.500 1 1.800 2.600 1 4.500-.3.700-1 1-1.700.8l-2.800-.9c-.6-.2-1-.7-1-1.300v-1.500a10 10 0 0 0-6 0v1.500c0 .6-.4 1.100-1 1.300l-2.800.9c-.7.2-1.400-.1-1.700-.8z', close: 'M6 6l12 12M18 6L6 18', send: 'M12 19V5M6 11l6-6 6 6',
  };
  const h = (tag, props = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) e[k] = v; else if (k === 'class') e.className = v; else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
    e.append(...kids.flat().filter((k) => k != null && k !== false)); return e;
  };
  const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ICON[name]); s.append(p); return s; };
  const round = (name, label, onclick, kind = '') => h('button', { class: `round ${kind}`, type: 'button', title: label, 'aria-label': label, onclick }, icon(name));
  const turn = (b, name, label, kind = '') => { const is = `${name}|${label}|${kind}`; if (b.is === is) return; b.is = is; b.className = `round ${kind}`; b.title = label; b.setAttribute('aria-label', label); b.replaceChildren(icon(name), ...b.querySelectorAll('i')); };
  const letter = (name) => [...(name || '?').trim()][0]?.toUpperCase() || '?';
  const WHY = {
    left: ['You left the meeting', ''], removed: ['You were taken out of the meeting', 'Whoever runs it did that.'], none: ['This meeting isn’t open', 'Whoever invited you has to open it first. Try again in a moment.'],
    full: ['The meeting is full', 'Ten people fit into it.'], lost: ['The connection was lost', ''], link: ['This link isn’t complete', 'Copy all of it, up to the last letter.'],
  };

  /**
   * Opens a meeting in `root`. `link` is what stands behind the # as bytes, `lead` the key of whoever runs it, and `url` the address of the line.
   * `kept` hears the number of each new list, and `least` is the last one it heard. `made` stands in for camera and microphone in a test.
   */
  function open({ root, link, lead, url, name = '', least = 0, kept, made, closed, invite }) {
    const media = new Meet.Media({ made, on: { state, chat, over, loud, seen, ended, kept: (n) => kept?.(n), failed: (e) => console.warn(e), numbers: (n) => { me.numbers = n; } } });
    const me = { media, s: null, talk: [], numbers: null }; let mic = true, cam = true, joined = false, room = null;
    const shut = (why) => { room = null; const [title, more] = WHY[why] || WHY.lost; root.replaceChildren(h('div', { class: 'over' }, h('h1', {}, title), more && h('p', {}, more), why !== 'link' && why !== 'removed' && h('button', { class: 'pill', onclick: () => (closed ? closed(true) : location.reload()) }, why === 'left' ? 'Join again' : 'Try again'))); };
    if (!link) { shut('link'); return me; }
    const lacks = Meet.lacks(); if (lacks) { root.replaceChildren(h('div', { class: 'over' }, h('h1', {}, 'This browser can’t open meetings'), h('p', {}, lacks))); return me; }
    before();

    // ---- before ----

    function before() {
      const film = h('video', { class: 'mirror', autoplay: true, playsinline: true }), face = h('div', { class: 'face' }, letter(name)); film.muted = true;
      const says = h('p', { class: 'small', role: 'status' }), field = h('input', { placeholder: 'Your name', 'aria-label': 'Your name', maxlength: 60, autocomplete: 'name', value: name });
      const go = h('button', { class: 'pill' }, lead ? 'Start' : link[0] ? 'Join' : 'Ask to join'), b1 = round('mic', '', () => { mic = !mic; media.mute(!mic); show(); }), b2 = round('cam', '', async () => { cam = !cam; b2.disabled = true; try { await media.camera(cam); } catch (e) { cam = false; tell(e, 'camera'); } b2.disabled = false; show(); });
      const tell = (e, what) => { says.textContent = e.name === 'NotAllowedError' ? `The browser doesn’t allow the ${what}. You can allow it beside the address, or join without it.` : e.name === 'NotFoundError' ? `No ${what} was found. You can join without it.` : `The ${what} didn’t start. Another program may be using it.`; };
      const show = () => {
        turn(b1, mic && media.tracks.voice ? 'mic' : 'mute', mic ? 'Turn the microphone off' : 'Turn the microphone on', mic && media.tracks.voice ? '' : 'off'); turn(b2, media.tracks.camera ? 'cam' : 'blind', cam ? 'Turn the camera off' : 'Turn the camera on', media.tracks.camera ? '' : 'off');
        const t = media.tracks.camera; film.hidden = !t; if (t && film.srcObject?.getVideoTracks()[0] !== t) film.srcObject = new MediaStream([t]);
        go.disabled = !field.value.trim();
      };
      field.oninput = () => { face.textContent = letter(field.value); show(); };
      const form = h('form', { onsubmit: async (e) => { e.preventDefault(); if (go.disabled || joined) return; joined = true; go.disabled = true; name = field.value.trim(); try { await media.join({ url, link, lead, name, least }); media.mute(!mic || !media.tracks.voice); media.put({ set: { cam: !!media.tracks.camera } }); waiting(); } catch (x) { joined = false; says.textContent = x.message; show(); } } },
        h('h1', {}, lead ? 'Your meeting' : 'You’re invited to a meeting'), h('p', {}, link[0] || lead ? 'Your voice and picture are encrypted on this device, and only the people in the meeting can open them.' : 'Whoever runs it lets you in. Your voice and picture are encrypted on this device, and only the people in the meeting can open them.'), field, go, says);
      root.replaceChildren(h('div', { class: 'before' }, h('div', {}, h('div', { class: 'who self' }, face, film), h('div', { class: 'bar' }, b1, b2)), form));
      show(); field.focus();
      (async () => { try { if (made) await media.devices(); else { try { await media.devices({ mic: true }); } catch (e) { mic = false; tell(e, 'microphone'); } if (cam) try { await media.devices({ cam: true }); } catch (e) { cam = false; tell(e, 'camera'); } } } catch (e) { tell(e, 'camera'); } show(); })();
    }
    function waiting() { root.replaceChildren(h('div', { class: 'over', role: 'status' }, h('div', { class: 'wait' }), h('h1', {}, lead || link[0] ? 'Joining…' : 'Whoever runs the meeting will let you in'), !lead && !link[0] && h('p', {}, `They see that “${name}” wants to join.`), h('button', { class: 'pill soft', onclick: () => leave() }, 'Cancel'))); }

    // ---- inside ----

    const tiles = new Map(), quiet = new Map(); let large = null, side = null, unread = 0, rung = 0, asks = 0, saying = null, awake = null;
    const copier = () => { const b = h('button', { class: 'pill soft', type: 'button', onclick: () => navigator.clipboard.writeText(invite).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy the link'; }, 2000); }, () => say('The browser doesn’t allow copying.')) }, 'Copy the link'); return b; };
    const isPhone = !navigator.mediaDevices?.getDisplayMedia;
    function enter() {
      const stage = h('main', { class: 'stage still' }), says = h('div', { class: 'says', role: 'status', hidden: true }), card = h('div', { class: 'card', role: 'alertdialog', hidden: true });
      const b = {
        mic: round('mic', '', () => { if (!media.tracks.voice) return media.devices({ mic: true }).then(() => media.mute(false), () => say('The browser doesn’t allow the microphone.')); media.mute(me.s.mic); }),
        cam: round('cam', '', () => media.camera(!me.s.cam).then(place, () => say('The browser doesn’t allow the camera.'))),
        screen: round('screen', '', () => media.share(!me.s.screen).catch((e) => e.name !== 'NotAllowedError' && say('The screen can’t be shared here.'))),
        hand: round('hand', '', () => media.put({ set: { hand: !me.s.hand } })), chat: round('chat', '', () => aside('chat')), people: round('people', '', () => aside('people')), leave: round('leave', 'Leave', () => (me.s.leads && me.s.people.length ? ending() : leave()), 'leave'),
      };
      b.screen.hidden = isPhone;
      const alone = h('div', { class: 'alone', hidden: true }, h('span', {}, 'Nobody else is here yet.'), invite && copier());
      room = { stage, says, card, b, alone, el: h('div', { class: 'room' }, stage, h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Meeting' }, ...Object.values(b))) };
      stage.append(says, card, alone); root.replaceChildren(room.el);
      new ResizeObserver(() => { stage.classList.add('still'); place(); requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove('still'))); }).observe(stage);
      const wake = async () => { try { awake = await navigator.wakeLock?.request('screen'); } catch { /* the screen may go dark then */ } }; wake(); document.addEventListener('visibilitychange', () => { if (room && !document.hidden) wake(); });
    }
    document.addEventListener('keydown', (e) => { if (!room || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === 'm') room.b.mic.click(); else if (e.key === 'v') room.b.cam.click(); else if (e.key === 'h') room.b.hand.click(); });
    const say = (words) => { room.says.textContent = words; room.says.hidden = false; clearTimeout(saying); saying = setTimeout(() => { saying = null; line(); }, 4000); };
    /** What lasts, such as a lost connection. */
    const line = () => { if (saying || !room) return; const s = me.s, words = !s.open ? 'The connection is gone. Trying again…' : s.lost ? 'Whoever runs the meeting has lost the connection. Nobody new can come in until they’re back.' : s.thin ? 'This month’s traffic is used up, so there are only voices.' : ''; room.says.textContent = words; room.says.hidden = !words; };

    function state(s) {
      me.s = s;
      if (!joined || s.seat == null) return;
      if (!room) enter();
      const { b } = room;
      turn(b.mic, s.mic ? 'mic' : 'mute', s.mic ? 'Turn the microphone off (M)' : 'Turn the microphone on (M)', s.mic ? '' : 'off'); turn(b.cam, s.cam ? 'cam' : 'blind', s.cam ? 'Turn the camera off (V)' : 'Turn the camera on (V)', s.cam ? '' : 'off');
      turn(b.screen, 'screen', s.screen ? 'Stop sharing' : 'Share your screen', s.screen ? 'on' : ''); turn(b.hand, 'hand', s.hand ? 'Lower your hand (H)' : 'Raise your hand (H)', s.hand ? 'on' : ''); turn(b.chat, 'chat', 'Chat', side === 'chat' ? 'on' : ''); turn(b.people, 'people', `People, ${s.people.length + 1}`, side === 'people' ? 'on' : '');
      room.alone.hidden = !invite || s.people.length > 0;
      ask(); line(); place(); if (side === 'people') aside('people', true);
    }
    /** Somebody wants to come in. It rings once for each new one. */
    function ask() {
      const w = me.s.leads ? me.s.waiting : [], key = w.map((x) => x.n).join();
      if (w.length > asks) ring(); asks = w.length;
      if (room.card.key === key) return; room.card.key = key; room.card.hidden = !w.length; if (!w.length) return;
      const all = (what) => () => { for (const x of w) media.call(what, x.n); };
      room.card.replaceChildren(h('strong', {}, w.length === 1 ? `${w[0].name} wants to join` : `${w.length} people want to join`), h('p', {}, w.length === 1 ? 'Anybody can type this name.' : w.map((x) => x.name).join(', ')),
        h('div', {}, h('button', { class: 'pill soft', onclick: all('sendAway') }, 'No'), h('button', { class: 'pill', onclick: all('letIn') }, w.length === 1 ? 'Let in' : 'Let all in')));
    }
    function ring() { const c = media.sound; if (!c || Date.now() - rung < 3000) return; rung = Date.now(); for (const [at, f] of [[0, 660], [0.16, 880]]) { const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.4); } }

    /** The tile of somebody, or of their screen. The canvases are made when they are wanted. */
    function tile(id, seat, isShot) {
      let t = tiles.get(id); if (t) return t;
      const face = h('div', { class: 'face' }), label = h('span', {}), marks = h('div', { class: 'name' }, label), el = h('div', { class: `who new ${isShot ? 'shot' : ''}`, onclick: () => { large = large === id ? null : id; place(); } }, face, marks);
      t = { id, seat, isShot, el, face, label, marks, eyes: new Map(), seen: new Set() }; tiles.set(id, t); room.stage.append(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('new'))); return t;
    }
    function eye(t, stream, on) {
      const c = t.eyes.get(stream); if (on === !!c) return;
      if (on) { const n = h('canvas', {}); n.hidden = true; t.eyes.set(stream, n); t.face.after(n); media.show(t.seat, stream, n); } else { media.show(t.seat, stream, null); c.remove(); t.eyes.delete(stream); t.seen.delete(stream); }
    }
    function seen(seat, stream) { const t = tiles.get(stream === 3 ? `s${seat}` : `p${seat}`), c = t?.eyes.get(stream); if (!c) return; t.seen.add(stream); c.hidden = false; for (const [s, o] of t.eyes) o.style.zIndex = s === Math.max(...t.seen) ? 1 : 0; t.marks.style.zIndex = 2; }

    /** Where everybody goes. With a large one the others stand beside it, and otherwise all are of one size. */
    function place() {
      if (!room || !me.s) return;
      const s = me.s, W = room.stage.clientWidth, H = room.stage.clientHeight, GAP = 10; if (!W || !H) return;
      const all = [];
      for (const p of s.people) { if (p.screen && !p.away) all.push([`s${p.seat}`, p, true]); }
      for (const p of s.people) all.push([`p${p.seat}`, p, false]);
      const mine = { seat: s.seat, name: s.name, mic: s.mic, cam: s.cam, hand: s.hand, me: true }; all.push(['me', mine, false]);
      for (const [id, t] of tiles) if (!all.some((a) => a[0] === id)) { for (const k of [...t.eyes.keys()]) eye(t, k, false); t.el.remove(); tiles.delete(id); quiet.delete(t.seat); if (large === id) large = null; }
      const shot = all.find((a) => a[2]); const big = all.find((a) => a[0] === large)?.[0] ?? shot?.[0] ?? (all.length === 2 ? all[0][0] : null), others = all.filter((a) => a[0] !== big), at = new Map();
      if (big && all.length > 1) {
        if (all.length === 2 && !shot) { const w = Math.min(220, W * 0.3), k = W > H ? 0.62 : 1.3; at.set(big, [0, 0, W, H]); at.set(others[0][0], [W - w - 12, H - w * k - 12, w, w * k, true]); }
        else if (W > H * 1.1) { const w = Math.min(230, W * 0.24), k = Math.min(w * 0.62, (H - GAP * (others.length - 1)) / others.length); at.set(big, [0, 0, W - w - GAP, H]); others.forEach((a, i) => at.set(a[0], [W - w, i * (k + GAP), w, k, true])); }
        else { const w = Math.min(120, (W - GAP * (others.length - 1)) / others.length), k = Math.max(w, Math.min(110, H * 0.2)); at.set(big, [0, 0, W, H - k - GAP]); others.forEach((a, i) => at.set(a[0], [i * (w + GAP), H - k, w, k, true])); }
      } else {
        let best = [0, 1]; for (let c = 1; c <= all.length; c++) { const r = Math.ceil(all.length / c), w = (W - GAP * (c - 1)) / c, k = (H - GAP * (r - 1)) / r, size = Math.min(w, k * 1.5) * Math.min(k, w * 0.9); if (size > best[0]) best = [size, c]; }
        const c = best[1], r = Math.ceil(all.length / c), k = (H - GAP * (r - 1)) / r, w = Math.min((W - GAP * (c - 1)) / c, k * 1.9);
        all.forEach((a, i) => { const y = Math.floor(i / c), n = y === r - 1 ? all.length - y * c : c, left = (W - n * w - (n - 1) * GAP) / 2; at.set(a[0], [left + (i % c) * (w + GAP), y * (k + GAP), w, k]); });
      }
      const wants = [], wide = [...at.values()].filter((p) => p[2] > 420).length;
      for (const [id, p, isShot] of all) {
        const t = tile(id, p.seat, isShot), [x, y, w, k, small] = at.get(id);
        t.el.style.transform = `translate(${x}px,${y}px)`; t.el.style.width = `${w}px`; t.el.style.height = `${k}px`; t.el.style.zIndex = small && id !== big ? 2 : 1;
        t.el.classList.toggle('small', !!small); t.el.classList.toggle('away', !!p.away);
        const says = isShot ? `${p.name || 'Somebody'}’s screen` : p.me ? 'You' : p.name || 'Somebody'; if (t.label.textContent !== says) t.label.textContent = says; t.face.textContent = letter(p.name); t.face.hidden = isShot;
        const off = !isShot && !p.mic; if (off !== !!t.off) { t.off = off; if (off) t.marks.prepend(icon('mute')); else t.marks.querySelector('svg')?.remove(); }
        const hand = !isShot && p.hand; if (hand !== !!t.hand) { t.hand?.remove(); t.hand = hand ? h('div', { class: 'hand', title: 'Raised a hand' }, icon('hand')) : null; if (hand) { t.hand.style.zIndex = 3; t.el.append(t.hand); if (!p.me) say(`${p.name} raised a hand`); } }
        if (p.me) { const track = media.tracks.camera; if (track && s.cam) { if (!t.film) { t.film = h('video', { class: 'mirror', autoplay: true, playsinline: true }); t.film.muted = true; t.face.after(t.film); } if (t.film.srcObject?.getVideoTracks()[0] !== track) t.film.srcObject = new MediaStream([track]); } else { t.film?.remove(); t.film = null; } t.marks.style.zIndex = 2; continue; }
        const one = !isShot && p.cam && !p.away, two = one && (id === big || !small && w > 420 && wide <= 4);
        eye(t, 1, !!one); eye(t, 2, !!two); eye(t, 3, isShot);
        if (one) wants.push([p.seat, 1]); if (two) wants.push([p.seat, 2]); if (isShot) wants.push([p.seat, 3]);
      }
      const is = wants.join(); if (is !== me.wants || s.open !== me.was) { me.wants = is; me.was = s.open; media.put({ want: wants }); }
    }
    function loud(all) {
      const now = Date.now();
      for (const [seat, how] of all) { if (how > 0.02) quiet.set(seat, now); tiles.get(`p${seat}`)?.el.classList.toggle('talks', now - (quiet.get(seat) || 0) < 350); }
      me.loud = all; clearTimeout(me.hush); me.hush = setTimeout(() => { for (const t of tiles.values()) t.el.classList.remove('talks'); }, 500);
    }

    // ---- beside it ----

    function aside(what, again) {
      if (!again && side === what) what = null;
      side = what; room.aside?.remove(); room.aside = null;
      if (what === 'chat') { unread = 0; badge(); }
      if (what) {
        const head = (title) => h('header', {}, title, h('button', { 'aria-label': 'Close', onclick: () => aside(what) }, icon('close')));
        if (what === 'chat') {
          const list = h('div', { class: 'talk', role: 'log' }), field = h('input', { placeholder: 'Write to everybody', 'aria-label': 'Write to everybody', maxlength: 4000, autocomplete: 'off' });
          room.aside = h('aside', { class: 'side' }, head('Chat'), list, h('form', { onsubmit: (e) => { e.preventDefault(); const t = field.value.trim(); if (!t) return; field.value = ''; media.call('chat', t); chat(me.s.seat, t); } }, field, h('button', { class: 'round', 'aria-label': 'Send' }, icon('send')))); room.list = list; for (const m of me.talk) wrote(m); if (!me.talk.length) list.append(h('div', { class: 'none' }, 'What you write here goes only to those who are in the meeting now, and it’s gone afterwards.')); setTimeout(() => field.focus());
        } else {
          const s = me.s, row = (p, ...more) => h('li', {}, h('span', {}, p.me ? `${p.name} (you)` : p.name || 'Somebody'), p.hand && icon('hand'), icon(p.mic ? 'mic' : 'mute'), ...more);
          room.aside = h('aside', { class: 'side' }, head(`People, ${s.people.length + 1}`), invite && h('div', { class: 'invite' }, copier()), h('ul', {}, row({ ...s, me: true }), s.people.map((p) => row(p, s.leads && h('button', { onclick: (e) => more(e.currentTarget, p) }, 'More')))));
        }
        if (again) room.aside.style.animation = 'none'; room.el.append(room.aside);
      }
      if (!again) state(me.s);
    }
    function wrote({ seat, name: who, text }) { const l = room.list; l.querySelector('.none')?.remove(); if (l.last !== seat) l.append(h('div', { class: 'from' }, who)); l.last = seat; l.append(h('div', {}, text)); l.scrollTop = l.scrollHeight; }
    function badge() { const c = room.b.chat; c.querySelector('i')?.remove(); if (unread) c.append(h('i', {}, `${unread}`)); }
    function chat(seat, text) { const m = { seat, name: seat === me.s.seat ? 'You' : me.s.people.find((p) => p.seat === seat)?.name || 'Somebody', text }; me.talk.push(m); if (side === 'chat') wrote(m); else { unread++; badge(); say(`${m.name}: ${text.slice(0, 80)}`); } }
    function menu(...kids) { room.menu?.remove(); const m = room.menu = h('div', { class: 'more', role: 'menu' }, kids); room.el.append(m); setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true })); return m; }
    const more = (b, p) => { const m = menu(h('button', { onclick: () => { media.call('letLead', p.seat); say(`${p.name} can run this meeting too, now and later.`); } }, 'Let them run it too'), h('button', { class: 'bad', onclick: () => media.call('sendAway', p.seat) }, `Take ${p.name} out`)), r = b.getBoundingClientRect(); Object.assign(m.style, { right: `${innerWidth - r.right}px`, top: `${Math.min(r.bottom + 4, innerHeight - 120)}px` }); };
    const ending = () => { const r = room.b.leave.getBoundingClientRect(), m = menu(h('button', { onclick: () => leave() }, 'Leave, and the others go on'), h('button', { class: 'bad', onclick: () => { for (const p of me.s.people) media.call('sendAway', p.seat); setTimeout(leave, 300); } }, 'End it for everybody')); Object.assign(m.style, { right: `${Math.max(8, innerWidth - r.right - 40)}px`, bottom: `${innerHeight - r.top + 12}px` }); };

    let fell = 0;
    function ended(what) { if (what === 'camera') { fell = Date.now(); media.camera(false); } if (what === 'voice') media.mute(true); }
    function over(why) { awake?.release?.().catch(() => {}); media.leave(); shut(why); }
    function leave() { media.call('leave'); }
    addEventListener('pagehide', () => media.call('leave'));
    // A phone takes the camera away from an app that isn't in front, sometimes before the page hears that it isn't.
    let dark = false;
    if (location.host === 'allodial.invalid') document.addEventListener('visibilitychange', () => {
      if (!me.s) return;
      if (document.hidden) { dark = me.s.cam || Date.now() - fell < 3000; if (me.s.cam) media.camera(false).then(place); }
      else if (dark) { dark = false; media.camera(true).then(place, () => {}); }
    });
    Object.assign(me, { place, tiles, leave });
    return me;
  }
  const sorry = (root, title, more) => root.replaceChildren(h('div', { class: 'over', role: 'alert' }, h('h1', {}, title), h('p', {}, more)));
  return { open, sorry };
})();

if (document.getElementById('meet')) {
  // Whoever has a meeting open in Drive gives the key to lead it here. Guests have only the link.
  // So does an ordinary guest who opens the link in Drive, whose page is then Drive's own and not the server's.
  const root = document.getElementById('meet'), url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/meet/line`;
  const begin = (o) => { window.meeting = Meeting.open({ root, url, ...o, link: Meet.readLink(o.link) }); };
  if (window.name.startsWith('meeting-') || location.host === 'allodial.invalid') {
    (async () => {
      let o, why = 'Go back to Drive, and open the meeting there again.';
      try { o = window.name ? await window.opener?.Meetings?.given(window.name) : await fetch('given').then((r) => r.ok && r.json()); } catch (e) { why = e.message; }
      if (o) begin({ ...o, lead: o.lead && Uint8Array.from(o.lead) }); else Meeting.sorry(root, 'The meeting couldn’t be opened', why);
    })();
  } else begin({ link: location.hash.slice(1), invite: location.href, ...window.leads });
}
