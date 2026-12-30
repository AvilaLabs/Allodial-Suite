// Where the files are: on this computer, or on a server of somebody's own. The app keeps the code of the server and carries the
// requests. This is what the page shows of it, and nothing goes to a server before somebody has said yes to it here.
'use strict';

const Servers = (() => {
  const button = (text, onclick, kind = 'quiet edge') => h('button', { class: kind, onclick }, text);
  const is = () => S.place || {};
  /** Whether this Drive can use a server at all. The demo can't. */
  const can = () => !!(real && is().can), IT = Phone ? 'phone' : 'computer';
  const away = () => can() && !!is().server;
  const address = (s) => s.address.replace(/:7390$/, '');
  const ask = (what, value = '') => real.storage(what, value);
  /** The server of Avila Labs, where plans are sold. As long as there is none, nothing here speaks of plans. */
  const ours = () => !!is().ours && is().at === is().ours, sells = () => can() && !!is().ours;
  const line = (t) => t && t[0].toUpperCase() + t.slice(1).replace(/\.$/, '') + '.';

  // ---- how it is -------------------------------------------------------------------------------------------------

  /** Why the server doesn't take what is new, from the number that the engine gives. */
  const WHY = {
    5: ['The server is full', 'New files stay here until there’s space. Permanently delete something, or ask the server’s owner for more.'],
    6: ['The server isn’t accepting new files', 'You can still open everything on it. New files stay here for now.'],
    7: ['The server no longer recognizes your key', 'Your files here are safe. Ask the server’s owner for a new code.'],
    8: ['That address belongs to a different server', 'Nothing was sent. Check the address.'],
  };

  const TAKEN = ['The server has your files under another key', 'New files stay here for now. If you didn’t change your key, someone else has it. Go to Computers, find the one it came from and choose “It was stolen”.'];
  const OVER = ['Your plan has ended', 'You can still open and download everything. New files stay here until you renew.'];
  const why = (p) => (p.trouble === 6 && /later key/.test(p.why) ? TAKEN : p.trouble === 6 && /plan is over/.test(p.why) ? OVER : WHY[p.trouble]);

  /** What the line at the bottom says, or nothing if it is the same as without a server. */
  function status(waiting) {
    const calm = S.online && S.safe && !waiting && !S.over && !S.trouble && S.ready;
    if (!can()) return Phone && real && calm ? ['safe', 'Saved on this phone'] : null;
    const p = is(), n = waiting && `${words.count(waiting, 'change')} ${waiting === 1 ? 'is' : 'are'} waiting here`;
    if (!away()) return calm ? ['safe', p.next?.begun ? `Saved on this ${IT}, and on the way to your server` : `Saved on this ${IT}`] : null;
    if (why(p)) return ['stuck', `${why(p)[0]}. ${n ? n[0].toUpperCase() + n.slice(1) : 'You can keep working'}`];
    if (!S.online || p.waits && p.trouble) return ['stuck', `The server can’t be reached. ${n ? n[0].toUpperCase() + n.slice(1) : 'You can keep working'}`];
    if (p.on && !p.next?.begun) return ['stuck', `Another computer moved your files to ${address(p.on)}. Look under Storage`];
    return null;
  }

  // ---- under Storage ---------------------------------------------------------------------------------------------

  let full = null, asked = 0, before = '';
  const forget = () => { [full, asked] = [null, 0]; };
  /** How much there is at the server. It is asked when somebody looks, and every ten seconds after that. */
  function look() {
    if (!away() || is().notes !== is().at || performance.now() - asked < 9e3) return; // the notes are still elsewhere, and so would be the answer
    asked = performance.now();
    ask('full').then((r) => { full = r; if (S.view === 'storage') render(); }).catch(() => {});
  }

  /** What takes how much of what there is. `parts` are [what, size, class]. */
  function bar(parts, free, limit) {
    const used = parts.reduce((n, p) => n + p[1], 0), all = Math.max(1, used + free);
    return h('div', { class: 'room' },
      h('div', { class: 'room-says' }, h('span', {}, limit ? `${words.size(used)} of ${words.size(limit)} used` : `${words.size(used)} used`), h('span', {}, `${words.size(free)} free`)),
      h('div', { class: 'room-bar', role: 'img', 'aria-label': `${words.size(used)} used, ${words.size(free)} free` }, parts.filter((p) => p[1]).map((p) => h('i', { class: p[2], style: `width:${p[1] / all * 100}%` }))),
      h('ul', {}, parts.filter((p) => p[1] || p[2] === 'files').map((p) => h('li', {}, h('i', { class: p[2] }), `${p[0]} ${words.size(p[1])}`))));
  }

  /** The box at the top of Storage. `sizes` is what the files, the old versions and the deleted files take. */
  function section(sizes) {
    if (!can()) return null;
    look();
    last = sizes;
    const p = is(), box = (title, text, act, ...more) => h('div', { class: 'holds' }, h('div', { class: 'holds-says' }, h('div', {}, h('h2', {}, title), [text].flat().filter(Boolean).map((t) => h('p', {}, t))), act), ...more.filter(Boolean));
    const parts = [['Files', sizes.files, 'files'], ['Old versions', sizes.old, 'old'], ['Deleted files', sizes.gone, 'gone']];
    if (p.next?.begun) return moving(p, box);
    // One from before that still has something, and doesn't answer.
    const old = p.notes !== p.at && (!S.online || p.trouble === 8) && p.before?.find((b) => b.at === p.notes && !b.gone);
    const behind = old && `Some files are still on ${address(old)}, which is offline. Drive will continue when it’s back.`;
    if (!p.server) return box(`Your files are on this ${IT}`, old ? behind : `A server keeps them safe if this ${IT} breaks, and syncs them to your ${Phone ? 'computers' : 'other computers'}.`, old ? button('The old server is permanently gone', () => gone(old)) : button('Save to a server', () => sheet('storage')), bar(parts, p.free || 0));
    const wrong = why(p), known = full && !full.none;
    const says = wrong ? [wrong[1]]
      : old ? [behind]
      : !S.online || p.waits && p.trouble ? ['Can’t connect. You can keep working. Changes will sync later.']
      : S.trouble ? [line(S.trouble)]
      : p.notes !== p.at ? ['Almost done uploading.']
      : S.safe && !uploading().length ? ['All files are saved there, encrypted.'] : ['Uploading the latest changes.'];
    if (p.on && !wrong) says.push(`Another computer moved them to ${address(p.on)}. This one uses the old server until you switch.`);
    if (p.copying) says.push(`Copying to this ${IT}: ${p.copying.done} of ${p.copying.all} pieces.`);
    if (p.freeing) says.push(`Removing copies: ${p.freeing.done} of ${p.freeing.all} pieces.`);
    if (known && full.leaving) parts.push(['Removed, gone within 30 days', full.leaving, 'leaving']);
    const free = known ? (full.limit == null ? full.free : Math.max(0, Math.min(full.limit - full.used, full.free ?? Infinity))) : null;
    const open = known && !wrong && full.next === false && S.how === 'words' && !S.over; // nobody has said there which key comes next
    const plan = known && full.plan;
    if (plan && !wrong) says.push(plan.starting ? 'Your payment isn’t confirmed yet. Your plan starts automatically once it is.' : `${isOver(plan) ? 'Your plan ended on' : 'Your plan is active until'} ${date(plan.until)}.`);
    if (known && full.slow) says.push(`You’ve downloaded 1 TB this month. Downloads are slower until ${date(full.slow)}.`);
    return box(wrong ? wrong[0] : ours() ? 'Your files are on the server of Avila Labs' : `Your files are on your server at ${address(p.server)}`, says,
      h('div', { class: 'both' }, plan && button('Renew', buy, soon(plan) ? 'solid' : 'quiet edge'), p.on && button('Switch', () => own(p.on)), old && button('The old server is permanently gone', () => gone(old)), h('button', { class: 'quiet edge', onclick: (e) => menu(e.currentTarget, [
        ['Add another computer', another],
        plan && !plan.starting && !isOver(plan) && ['Add the end date to my calendar', () => note(plan.until)],
        !ours() && ['Change its address', newAddress],
        ['Move to another server', () => own()],
        [`Move back to this ${IT}`, home],
        [`Keep everything on this ${IT} too`, () => near(!p.near), p.near],
        !p.near && [`Remove the copies on this ${IT}`, removeCopies],
        (!S.online || p.trouble === 8) && ['The server is permanently gone', () => gone(p.server)],
        open && ['Protect it from a stolen computer', protect],
      ].filter(Boolean)) }, 'Change')),
      open && !isAway(p.at) && h('div', { class: 'holds-open' }, h('p', {}, 'If one of your computers is stolen, the thief could take over your storage on this server.'), button('Prevent that', protect)),
      free != null && bar(parts, free, full.limit));
  }

  // ---- a plan ----------------------------------------------------------------------------------------------------

  const DAY = 864e5, date = (t) => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const isOver = (plan) => plan.until * 1000 < Date.now(), soon = (plan) => plan.until * 1000 < Date.now() + 30 * DAY;
  /** What this browser remembers of a plan: when somebody went to the page to pay, and which reminder they have seen. */
  const kept = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
  const STATE = { seen: 'Your payment is on its way.', waits: 'Payment received. All spots are taken right now, and yours will open as soon as one is free.', back: 'That payment was reversed, so your plan isn’t active. You can pay again.' };

  /** Where a plan is bought. The page for that opens in the browser, and this notices by itself when it was paid for. `start` is the first
   *  start, where there are no files yet. */
  async function buy(start) {
    const box = dialog('server'), says = h('p', { class: 'hint', 'aria-live': 'polite' }, 'Connecting');
    let timer = null, first = null, begun = false, done = false;
    const close = button('Cancel', () => box.shut(), 'quiet'), show = (...parts) => box.replaceChildren(...parts);
    box.addEventListener('close', () => { clearTimeout(timer); timer = -1; if (!done && !ours() && !start?.step) ask('stop').catch(() => {}); });
    show(h('h2', {}, ours() ? 'Renew your plan' : 'A plan for your files'), says, h('div', { class: 'actions end' }, close));
    box.showModal();
    async function look() {
      let r = null, wait = 10000;
      try { r = await ask('plan'); } catch (e) { says.textContent = /^can.t reach/.test(e.message) ? `The server ${line(e.message).replace(/^C/, 'c')}` : line(e.message); }
      if (timer === -1) return; // closed meanwhile
      if (r) {
        forget();
        if (r.order?.taken || r.plan && !r.plan.starting) kept.set('plan-waits', null);
        const mine = r.place && (first ? r.plan?.until > (first.plan?.until || 0) : !ours());
        if (mine) return bought(r);
        if (!first) { first = r; offer(r); }
        const state = r.why ? line(r.why) : STATE[r.order?.state];
        says.textContent = state || (begun ? 'Waiting for your payment. You can close this. Drive will let you know when it arrives.' : '\u00a0');
      }
      timer = setTimeout(look, wait);
    }
    function offer(r) {
      const page = `${r.page}/plan${ours() || r.plan ? `?renew=${r.renew}` : ''}#from=${r.secret}`, sats = (n) => `${n.toLocaleString()} sats`;
      const go = h('a', { class: 'solid button', href: page, target: '_blank', rel: 'noreferrer', onclick: () => { begun = true; kept.set('plan-waits', String(Date.now())); go.textContent = 'Open the page again'; close.textContent = 'Close'; says.textContent = 'Waiting for your payment. You can close this. Drive will let you know when it arrives.'; } }, 'Go to the page');
      show(h('h2', {}, ours() ? 'Renew your plan' : `${words.size(r.room)} for your files`),
        h('p', {}, ours() && r.plan ? `${isOver(r.plan) ? 'Ended' : 'Active until'} ${isOver(r.plan) ? 'on ' : ''}${date(r.plan.until)}. ${isOver(r.plan) ? 'Nothing has been removed.' : 'Your new time is added after that date.'}` : `Stored on the Avila Labs server and synced to your ${Phone ? 'computers' : 'other computers'}. Everything is encrypted before it leaves this ${IT}, so we can’t read it.`),
        r.prices.length ? h('dl', { class: 'prices' }, [...r.prices].sort((a, b) => a.months - b.months).map((p) => h('div', {}, h('dt', {}, p.months === 12 ? 'One year' : words.count(p.months, 'month')), h('dd', {}, sats(p.sats), p.dollars ? h('span', {}, `about $${p.dollars}`) : '')))) : '',
        h('p', { class: 'note' }, 'You pay in your browser with bitcoin or a card. The payment page never sees your key. Your plan won’t renew automatically.'),
        says, h('div', { class: 'actions end' }, close, go));
    }
    function bought(r) {
      clearTimeout(timer);
      if (ours()) {
        done = true;
        show(h('h2', {}, 'Thank you'), h('p', {}, r.plan.starting ? 'Your payment is on its way. The new time is added once it’s confirmed.' : `Your plan is now active until ${date(r.plan.until)}.`), h('div', { class: 'actions end' }, !r.plan.starting && !kept.get('plan-noted') && button('Add the end date to my calendar', () => { box.shut(); note(r.plan.until); }, 'quiet'), button('Done', () => box.shut(), 'solid')));
        return render();
      }
      if (start?.step) { done = true; box.shut(); start.opening(); return void said(ask('begin')); }
      done = true; // from here on the next question stops it if somebody says no
      agree(box, r);
    }
    look();
  }

  /** Looks now and then whether something was paid for, and how long the plan still goes. Only for somebody who has one or went to buy one. */
  let looked = 0;
  async function mind(now) {
    if (now) looked = 0; // the test doesn't wait
    if (!sells() || !S.online || !S.ready || document.querySelector('dialog[open]')) return;
    const waits = +kept.get('plan-waits') || 0, late = Date.now() - waits > 40 * DAY;
    if (waits && late) kept.set('plan-waits', null);
    const paying = waits && !late, often = paying || full?.plan?.starting ? 5 * 6e4 : 6 * 36e5;
    if (!ours() && !paying || is().next && !ours() || looked && Date.now() - looked < often) return remind();
    looked = Date.now();
    try {
      if (ours() && !paying && !full?.plan?.starting) full = await ask('full');
      else {
        const before = full?.plan, r = await ask('plan');
        if (r.plan && !r.plan.starting) kept.set('plan-waits', null);
        if (ours()) full = await ask('full');
        else {
          await ask('stop');
          if (r.place) toast('Your plan is ready', 'Use it', buy);
        }
        if (ours() && r.plan && before && r.plan.until > before.until && !r.plan.starting && kept.get('plan-noted')) note(r.plan.until, true);
        if (ours() && r.plan && before && r.plan.until > before.until && !r.plan.starting) toast(`Your plan is now active until ${date(r.plan.until)}`);
      }
    } catch { looked = Date.now() - often + 6e4; } // again in a minute
    remind();
  }
  /** Puts the last day of the plan into the calendar that was changed last. It is one event, which moves when the plan is renewed. */
  async function note(until, quiet) {
    try {
      await loaded('calendar');
      const f = [...S.files.values()].filter((x) => x.type === 'calendar' && !x.side && !cur(x).gone).sort((a, b) => cur(b).t - cur(a).t)[0];
      const d = Calendar.readFile(f ? await bytesOf(f, cur(f)) : Calendar.blank()), day = (n) => { const t = new Date((until + n * 86400) * 1000); return `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`; };
      const about = 'Your plan won’t renew automatically. Everything keeps working for 14 more days. To renew, go to Storage in Allodial Drive.';
      const [e] = Calendar.readIcs(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:allodial-plan', `DTSTART;VALUE=DATE:${day(0)}`, `DTEND;VALUE=DATE:${day(1)}`, 'SUMMARY:Your plan at Avila Labs ends', `DESCRIPTION:${about.replace(/,/g, '\\,')}`, 'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-P7D', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')).calendars[0].events;
      const old = d.events.get(e.id);
      if (quiet && !old) return; // it was taken out again
      d.events.set(e.id, { ...old, ...e, cal: old?.cal || [...d.cals.keys()][0], seq: (old?.seq || 0) + 1 });
      const bytes = Calendar.writeFile(d), body = holding(Calendar, bytes);
      if (f) await change([[f, { body, size: bytes.length, ver: null, on: cur(f).ver ?? 'mine', goesOn: true }]], 'edited');
      else {
        const x = { id: real.newId(), type: 'calendar', v: [], sync: { state: 'safe' } };
        S.files.set(x.id, x);
        await change([[x, { name: freeName(`${PROGRAMS.calendar.blank}.${Calendar.ending}`, null), parent: null, gone: false, body, size: bytes.length }]], 'added');
      }
      kept.set('plan-noted', '1');
      if (!quiet) toast(`${date(until)} is in your calendar`);
    } catch (e) { if (!quiet) toast(`That didn’t work. ${e.message}`); }
  }
  /** A line above the files, 30, 7 and 1 days before the end and after it. Somebody who takes it away sees it again at the next of these. */
  function remind() {
    const plan = ours() && full?.plan, left = plan && !plan.starting && (plan.until * 1000 - Date.now()) / DAY, old = $('#plan-line');
    const step = !plan || plan.starting || left > 30 ? null : left > 7 ? 30 : left > 1 ? 7 : left > 0 ? 1 : plan.writes * 1000 > Date.now() ? 0 : -14;
    const sig = step == null || kept.get('plan-told') === `${plan.until} ${step}` ? null : `${plan.until} ${step}`;
    if (!sig) return fills();
    if (old?.dataset.sig === sig) return;
    old?.remove();
    const text = step > 0 ? `Your plan ends on ${date(plan.until)}.` : step === 0 ? `Your plan ended on ${date(plan.until)}. Everything keeps working until ${date(plan.writes)}.` : `Your plan has ended. You can open and download your files until ${date(plan.gone)}. After that, they’ll be removed from the server.`;
    $('#page').before(h('div', { id: 'plan-line', role: 'status', 'data-sig': sig }, h('p', {}, text), button('Renew', buy, 'solid'), button('Not now', () => { kept.set('plan-told', sig); remind(); }, 'quiet')));
  }
  /** The same line at 90 percent and when it's full, if there is nothing to say about the plan. */
  function fills() {
    const part = full?.limit ? full.used / full.limit : 0, step = part >= 1 ? 100 : part >= 0.9 ? 90 : 0, old = $('#plan-line');
    if (!step && full) kept.set('full-told', null);
    const sig = step && S.view !== 'storage' && kept.get('full-told') !== String(step) ? `full ${step}` : null;
    if ((old?.dataset.sig || null) === sig) return;
    old?.remove();
    if (!sig) return;
    const text = step === 100 ? `Your ${words.size(full.limit)} are full. New files can’t be saved to the server until you free up space.` : `${words.size(full.used)} of your ${words.size(full.limit)} are in use.`;
    $('#page').before(h('div', { id: 'plan-line', role: 'status', 'data-sig': sig }, h('p', {}, text), button('See what’s using the most space', () => go('storage'), 'solid'), button('Not now', () => { kept.set('full-told', String(step)); fills(); }, 'quiet')));
  }
  setInterval(() => mind(), 5000);
  /** For the test, as if the plan ended in so many days. */
  const pretend = (days) => { const until = Date.now() / 1000 + days * 86400; full.plan = { until, writes: until + 14 * 86400, gone: until + 104 * 86400 }; looked = Date.now(); remind(); };
  const noted = (days) => note(Date.now() / 1000 + days * 86400);
  const pretendFull = (part) => { full.used = full.limit * part; looked = Date.now(); remind(); };

  let last = null;
  /** What the box says is made anew whenever the line at the bottom is, so that both say the same. Its buttons stay, as a menu may be open. */
  function says() {
    const old = S.view === 'storage' && $('.holds-says > div'), now = old && last && section(last)?.querySelector('.holds-says > div');
    if (now && now.textContent !== old.textContent) old.replaceWith(now);
  }

  /** Somebody can say that they know, and then the line doesn't come back for this server. */
  const isAway = (at) => { try { return !!localStorage.getItem('server-open ' + at); } catch { return false; } };
  const ONCE = 'If one of your computers is stolen, no one can take over your files without your words.';
  /** Only for somebody who opens Drive with words. Words that are kept in the Allodial Key app or on a signing device don't belong in here. */
  function protect() {
    const box = dialog('server'), at = is().at;
    const f = wordsField(async (w) => { await ask('next', w); forget(); box.shut(); toast('Your storage is now protected'); render(); }, 'Use them');
    const never = button('Don’t show this again', () => { try { localStorage.setItem('server-open ' + at, '1'); } catch {} box.shut(); render(); }, 'link');
    box.append(h('h2', {}, 'Protect this server from a stolen computer'), h('p', {}, `Drive tells the server now which key of yours comes next. ${ONCE}`),
      h('p', { class: 'note' }, 'Your words are used once and not saved.'),
      h('div', { class: 'typing' }, f.area, f.hint), isAway(at) ? '' : never, h('div', { class: 'actions end' }, button('Not now', () => box.shut(), 'quiet'), f.ok));
    box.showModal();
  }

  /** Some of these names, so that it can be read. */
  const some = (names) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');
  let lacks = [];
  /** The key can't be changed at the server, since somebody else was there first. `then` changes it here, once the files are. */
  async function taken(box, it, then, why) {
    const from = address(is().server || { address: 'the server' }), leave = () => ask('drop').catch(() => {});
    box.classList.add('server'); // it looks like the other dialogs about servers from here on
    box.addEventListener('close', leave);
    const say = (trouble) => {
      const all = `All of your files are on this ${IT}.`, only = `${words.count(lacks.length, 'file')} ${lacks.length === 1 ? 'is' : 'are'} only on that server: ${some(lacks)}. Drive fetches ${lacks.length === 1 ? 'it' : 'them'} first, as long as the server still gives ${lacks.length === 1 ? 'it' : 'them'} out. What it doesn’t give is lost.`;
      box.replaceChildren(h('h2', {}, 'You’ve lost control of this server'), h('p', {}, /doesn't know/.test(why) ? `${from} no longer recognizes your keys. The server’s owner may have removed your storage, or someone with your old key took it over more than 30 days ago. Nothing was changed.` : `Someone with your old key has taken over your storage at ${from}. Drive can’t change your key there. Nothing was changed.`),
        h('p', {}, lacks.length ? only : all), h('p', {}, `Drive can stop using that server, keep your files on this ${IT} and change your key here.${it ? ` ${it[0].toUpperCase() + it.slice(1)} gets nothing new then.` : ''} After that you can save them to another server, with a new code.`),
        trouble && h('p', { class: 'hint', role: 'alert' }, trouble) || '', h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), button(trouble ? 'Try again' : 'Keep them here', go, 'solid')));
    };
    async function go() {
      box.replaceChildren(h('h2', {}, 'One moment'), h('ol', { class: 'steps' }, h('li', {}, h('span', { class: 'mark moving spin', html: ICON.moving }), `Bringing everything to this ${IT}`)), h('div', { class: 'actions end' }, button('Stop', () => said(ask('stop')), 'quiet')));
      try { await ask('leave'); lacks = await ask('lacking'); } catch (e) { return say(line(e.message)); }
      box.removeEventListener('close', leave);
      then();
    }
    try { lacks = await ask('lacking'); } catch (e) { lacks = []; return say(line(e.message)); }
    say();
  }
  /** What to say about it once the key is changed. */
  const left = () => h('p', {}, `Your files are on this ${IT} now${lacks.length ? `, except ${some(lacks)}, which the server didn’t give out any more` : ''}. You can save them to another server under Storage.`);

  function moving(p, box) {
    const m = p.moving, part = m ? m.done / Math.max(1, m.all) : 0;
    const back = !p.next.address, to = back ? `this ${IT}` : address(p.next);
    const title = p.failed ? (back ? `Your files aren’t all on this ${IT} yet` : 'Your files aren’t on the server yet') : `Your files are on their way ${back ? 'back ' : ''}to ${to}`;
    return box(title, p.failed ? [line(p.failed), 'Everything is as it was.'] : ['Nothing changes until the upload is finished. You can keep working or close Drive. It continues the next time you open it.', p.waits && line(p.waits) + ' Drive will try again automatically.', m?.gone && `${words.count(m.gone, 'piece')} can’t be found here any more, so ${m.gone === 1 ? 'it' : 'they'} can’t be moved.`],
      h('div', { class: 'both' }, p.failed && button('Try again', () => said(ask('yes'))), button('Stop moving', () => said(ask('stop')))),
      !p.failed && h('div', { class: 'room' }, h('div', { class: 'room-bar', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.floor(part * 100) }, h('i', { class: 'files', style: `width:${part * 100}%` })), h('div', { class: 'room-says' }, h('span', {}, m ? `${Math.floor(part * 100)}% is there` : 'Connecting'))));
  }

  const all = () => { const files = [...S.files.values()].filter((x) => !isFolder(x)); return [files.length, files.reduce((n, x) => n + whole(x), 0)]; };
  function home() {
    const box = dialog(), [n, size] = all(), free = is().free, from = address(is().server);
    box.append(h('h2', {}, `Move your files back to this ${IT}?`), h('p', {}, `${words.count(n, 'file')}, ${words.size(size)}, will be kept here${free ? `, where ${words.size(free)} are free` : ''}. Nothing changes until this is finished.`),
      h('p', {}, `After that, this ${IT} stops syncing with ${from}. If this ${IT} breaks, you’ll lose anything you added since.`),
      h('p', { class: 'note' }, 'Your other computers keep using the server. Your files stay on it, encrypted, until the server’s owner removes them.'),
      free && size > free && h('p', { class: 'hint', role: 'alert' }, 'There may not be enough space here.') || '',
      h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), button('Move them back', () => { box.shut(); said(ask('home').then(() => ask('yes'))); }, 'solid')));
    box.showModal();
  }
  const said = (p) => p.catch((e) => toast(line(e.message)));
  function near(on) {
    const go = () => said(ask('near', on));
    if (!on) return go();
    const box = dialog(), size = [...S.files.values()].reduce((n, f) => n + whole(f), 0);
    box.append(h('h2', {}, `Keep everything on this ${IT} too?`), h('p', {}, `Every file will be available offline. This uses about ${words.size(size)} here${is().free ? `, where ${words.size(is().free)} are free` : ''}.`),
      h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), button('Keep it here too', () => { box.shut(); go(); }, 'solid')));
    box.showModal();
  }

  /** Only for a server that doesn't answer. The app asks it once more before it believes this. */
  function gone(server) {
    const box = dialog(), what = h('div', {}, h('p', {}, 'Checking files on this device')), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
    const ok = button('It’s permanently gone', async () => {
      ok.disabled = true;
      hint.textContent = 'Asking the server once more';
      try { await ask('gone', server.at); box.shut(); } catch (e) { hint.textContent = line(e.message); ok.disabled = false; }
    }, 'solid danger');
    ok.disabled = true;
    ask('lost').then(({ many, some }) => {
      what.replaceChildren(...(many ? [h('p', {}, h('strong', {}, `${words.count(many, 'file')} ${many === 1 ? 'was' : 'were'} only on the server and can’t be opened after this:`)), h('ul', { class: 'lost' }, some.slice(0, 8).map((n) => h('li', {}, n)), many > 8 && h('li', {}, `and ${many - 8} more`))]
        : [h('p', {}, `All your files are complete on this ${IT}.`)]));
      ok.disabled = false;
    }).catch((e) => { what.replaceChildren(h('p', {}, line(e.message))); });
    box.append(h('h2', {}, `Is the server at ${address(server)} permanently gone?`), h('p', {}, 'Only use this if the server is never coming back. If it’s just offline, wait. Drive reconnects automatically.'),
      h('p', {}, `Drive will continue with the files on this ${IT}. You can save them to another server.`), what,
      h('p', { class: 'note' }, `Changes that haven’t synced from your other computers can only be recovered there. Old versions and deleted files that aren’t on this ${IT} will be lost. Do this on each of your other computers too.`),
      hint, h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), ok));
    box.showModal();
  }

  function removeCopies() {
    const box = dialog();
    box.append(h('h2', {}, `Remove the copies on this ${IT}?`), h('p', {}, `Your files stay on ${address(is().server)}. You’ll need a connection to open them here.`),
      h('p', {}, 'Each copy is checked against the server before it’s removed.'), ...(Phone ? [] : [h('p', { class: 'note' }, 'Files in your Allodial Drive folder stay where they are.')]),
      h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), button('Remove them', () => {
        box.shut();
        said(ask('free').then((r) => toast(r.stay ? `${words.size(r.bytes)} removed. ${words.count(r.stay, 'piece')} stayed, since the server couldn’t show that it has ${r.stay === 1 ? 'it' : 'them'}`
          : r.stopped ? `${words.size(r.bytes)} removed. The rest has to be uploaded first` : r.bytes ? `${words.size(r.bytes)} freed on this ${IT}` : `There were no copies on this ${IT}`)));
      }, 'solid')));
    box.showModal();
  }

  // ---- the sheet -------------------------------------------------------------------------------------------------

  const SHEETS = {
    storage: ['Keep your files on a server too', `They’re only on this ${IT} now. A server keeps them safe if it breaks and syncs them to your ${Phone ? 'computers' : 'other computers'}. Files are encrypted before they’re uploaded.`],
    file: ['Save this to the cloud', `It’s already saved on this ${IT}. A server also keeps it safe if this ${IT} breaks. This applies to all your files.`],
    photos: ['Back up your photos', `New photos are uploaded automatically and encrypted. Right now they’re only on this ${IT}.`],
    computers: ['The same files on two computers', 'Both computers need to use the same server.'],
    meet: ['Start a meeting', 'Up to ten people can join with a link, right in their browser. Meetings are encrypted and need a server.'],
    others: ['The same on your other computers', 'Your files are saved here. A server syncs them to your other computers.'],
  };
  /** It only comes when somebody clicks on something that needs a server, and nothing is remembered of a no. */
  function sheet(which) {
    if (away()) return which === 'computers' ? another() : toast(S.online && S.safe ? 'It’s on your server' : 'It’s on its way to your server');
    if (is().next?.begun) return which === 'computers' ? another() : toast('Your files are on their way to your server');
    const [title, text] = SHEETS[which], box = dialog();
    box.append(h('h2', {}, title), h('p', {}, text), h('div', { class: 'actions end' }, button('Not now', () => box.shut(), 'quiet'), button('Use my own server', () => { box.shut(); own(); }, sells() ? 'quiet edge' : 'solid'), sells() && button('See the plan', () => { box.shut(); buy(); }, 'solid') || ''));
    box.showModal();
  }
  /** A line for a menu, only where there is no server yet. */
  const entry = (text, which) => can() && !away() && !is().next?.begun && [text, () => sheet(which)];

  const HOW = () => [h('p', {}, 'Run this on the computer that will store your files. It prints a code.'), h('pre', { class: 'command' }, 'allodial-drive serve FOLDER ADDRESS'), h('p', { class: 'note' }, 'FOLDER is where the files go. ADDRESS is that computer’s address, like 192.168.1.20. To add another person or key, run allodial-drive place FOLDER to get a new code.')];

  /** The field for a code, and the camera if there is one. `take` gets what the server said, and throws if that isn't right. */
  function codeField(take) {
    const field = h('textarea', { class: 'server-code', rows: 4, placeholder: 'allodrive1…', 'aria-label': 'Server code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off' }), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0'), eyeAt = h('div', {});
    let eye = null;
    const shut = () => { eye?.stop(); eye = null; eyeAt.replaceChildren(); };
    const ok = button('Connect', async () => {
      const code = field.value.replace(/\s+/g, '');
      if (!code) { hint.textContent = 'Enter the code first.'; return field.focus(); }
      ok.disabled = true;
      hint.textContent = 'Connecting';
      try { const r = await ask('look', code); shut(); await take(r); } catch (e) { hint.textContent = line(e.message); } finally { ok.disabled = false; }
    }, 'solid');
    const scan = typeof Scan !== 'undefined' && navigator.mediaDevices && button('Scan it', () => {
      if (eye) return shut();
      eye = Scan.camera({ onread: (bytes) => { const t = new TextDecoder().decode(bytes); if (/^allodrive1/i.test(t)) { field.value = t.toLowerCase(); shut(); ok.click(); } else hint.textContent = 'That isn’t a server code.'; }, onfail: (why) => { shut(); hint.textContent = why || 'No camera found.'; } });
      if (eye) eyeAt.replaceChildren(h('div', { class: 'device-eye' }, eye));
    });
    return { field, hint, ok, scan, eyeAt, shut };
  }

  /** Chooses a server while there are files already, here or on another server. With `on` it is the one that another computer has named. */
  function own(on) {
    const box = dialog('server');
    if (on) {
      const hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0'), ok = button('Switch', async () => {
        ok.disabled = true;
        hint.textContent = 'Connecting';
        try {
          const r = await ask('look', on.code);
          if (!r.same && !r.knows) { await ask('stop'); throw new Error('That server has no files for your key, so nothing was changed'); }
          r.same ? box.shut() : agree(box, r);
        } catch (e) { hint.textContent = line(e.message); ok.disabled = false; }
      }, 'solid');
      box.append(h('h2', {}, `Switch to ${address(on)}?`), h('p', {}, 'Another computer moved your files to that server. If that wasn’t you, don’t switch, and check Computers for one you don’t recognize.'),
        hint, h('div', { class: 'actions end' }, button('Not now', () => box.shut(), 'quiet'), ok));
      return box.showModal();
    }
    const f = codeField((r) => (r.same ? (box.shut(), toast('You’re already using this server')) : agree(box, r)));
    box.addEventListener('close', f.shut);
    box.append(h('h2', {}, away() ? 'Move to another server' : 'Use my own server'), ...HOW(), f.eyeAt, f.field, f.hint, h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), f.scan || '', f.ok));
    box.showModal();
    f.field.focus();
  }

  /** The last question before anything goes to a server. */
  function agree(box, { server, knows, plan }) {
    let yes = false;
    box.addEventListener('close', () => yes || ask('stop').catch(() => {}));
    const there = knows?.limit != null ? knows.limit - knows.used : knows?.free, what = h('p', {}), tight = h('p', { class: 'hint', role: 'alert' });
    const asks = S.how === 'words' && (knows ? knows.next === false : true);
    const begin = () => { yes = true; box.shut(); said(ask('yes')); S.view === 'storage' ? toast('Your files are on their way to your server') : toast('Your files are on their way to your server', 'Look', () => go('storage')); };
    const move = button('', () => (asks ? lastly() : begin()), 'solid');
    // More can come in from the folder while this is open, and it has to be right when somebody says yes.
    const count = () => {
      const [files, size] = all();
      what.textContent = files ? `${words.count(files, 'file')}, ${words.size(size)}, will be uploaded, encrypted. Nothing changes until it’s finished.` : 'You have no files to upload yet. New files will be saved there, encrypted.';
      tight.textContent = there != null && size > there ? `There’s only space for ${words.size(there)}, so not everything will fit.` : '';
      move.textContent = files ? 'Move them' : 'Use it';
    }, again = setInterval(count, 500);
    count();
    box.addEventListener('close', () => clearInterval(again));
    box.replaceChildren(h('h2', {}, plan ? 'Your plan is ready' : `Connected to ${address(server)}`), h('p', {}, plan && !knows?.used ? `You have ${words.size(knows?.limit || 0)} on the server of Avila Labs.` : knows ? `Your key already has ${words.size(knows.used)} there. Those files will be combined with the ones here.` : 'This server has no files of yours yet.'),
      what, away() ? h('p', { class: 'note' }, `Your other computers will ask you before they switch. Your files on ${address(is().server)} stay there, encrypted, until the server’s owner removes them.`) : '', tight, h('div', { class: 'actions end' }, button('Not now', () => box.shut(), 'quiet'), move));
    function lastly() {
      clearInterval(again);
      const f = wordsField(async (w) => { await ask('next', w); begin(); }, move.textContent);
      box.replaceChildren(h('h2', {}, 'Enter your key'), h('p', {}, ONCE), h('p', { class: 'note' }, 'Your words are used once to set up protection and aren’t saved. You can also do this later under Storage.'),
        h('div', { class: 'typing' }, f.area, f.hint), h('div', { class: 'actions end' }, button('Skip it', begin, 'quiet'), f.ok));
      f.area.focus();
    }
  }

  function another() {
    const box = dialog('server');
    box.append(h('h2', {}, 'Add another computer'), h('p', {}, `Install Drive there and choose “My files are on a server” when it starts. ${ours() ? 'Then choose “I have a plan from Avila Labs”, and use' : 'Enter your server code, then use'} the same Allodial Key as here.`),
      ours() ? '' : h('p', { class: 'note' }, 'Use the same code as here, or a new one from the server.'), h('div', { class: 'actions end' }, button('Done', () => box.shut(), 'solid')));
    box.showModal();
  }

  function newAddress() {
    const box = dialog(), field = h('input', { type: 'text', class: 'secret', value: is().server.address, 'aria-label': 'Address of the server', spellcheck: 'false' }), hint = h('p', { class: 'hint', 'aria-live': 'polite' }, '\u00a0');
    const ok = button('Change it', async () => {
      ok.disabled = true;
      hint.textContent = 'Connecting';
      try { await ask('address', field.value); box.shut(); toast('Server address updated'); } catch (e) { hint.textContent = line(e.message); } finally { ok.disabled = false; }
    }, 'solid');
    box.append(h('h2', {}, 'Change the address'), h('p', {}, 'Use this if your server has a new address. Drive checks that it’s the same server.'), field, hint, h('div', { class: 'actions end' }, button('Cancel', () => box.shut(), 'quiet'), ok));
    box.showModal();
    field.select();
  }

  // ---- the first start -------------------------------------------------------------------------------------------

  /** `at` is the first start: how it shows something, where back leads, and what comes when the server is known. */
  function first(at) {
    const f = codeField(async (r) => { if (!r.same) await ask('first'); at.then(r.server); });
    const back = button('Back', () => { f.shut(); at.back(); }, 'quiet');
    const mine = sells() && button('I have a plan from Avila Labs', async (e) => {
      e.target.disabled = true; f.hint.textContent = 'Connecting';
      try { const r = await ask('ours'); f.shut(); await ask('first'); at.then(r.server); } catch (x) { f.hint.textContent = line(x.message); e.target.disabled = false; }
    }, 'link');
    at.step(h('h1', {}, 'Connect to your server'), h('p', {}, 'Enter the code you used on your other computer, or a new one from the server’s owner.'), f.eyeAt, f.field, f.hint, mine || '', h('div', { class: 'actions' }, back, f.scan || '', f.ok));
    f.field.focus();
  }
  const chosen = () => (can() && (is().chosen ? is().next : is().server)) || null;

  /** The server is there, and it has nothing under the key that was given. */
  function stranger(at) {
    const p = is(), leave = button('Try another key', at.leave, 'quiet'), here = p.new && button('Without this server', async () => { await said(ask('stop')); at.opening(); said(ask('begin')); }, 'link');
    if (p.failed) {
      const f = codeField(async () => { at.opening(); await ask('begin'); });
      return at.step(h('h1', {}, 'The server didn’t accept the code'), h('p', {}, line(p.failed)), h('p', {}, 'Each code works for one key. The server’s owner can create a new one with allodial-drive place FOLDER.'), f.eyeAt, f.field, f.hint, here, h('div', { class: 'actions' }, leave, f.scan || '', f.ok));
    }
    if (p.ours && p.at === p.ours) return at.step(h('h1', {}, 'This key has no plan yet'), h('p', {}, 'If you bought a plan, it’s on a different key. You can start a new one with this key.'), here, h('div', { class: 'actions' }, leave, button('See the plan', () => buy(at), 'solid')));
    at.step(h('h1', {}, 'Your key is new to this server'), h('p', {}, `${address(p.server)} has no files for this key yet. If you have files there, you used another key for them.`), here, h('div', { class: 'actions' }, leave, button('Start here', () => { at.opening(); said(ask('begin')); }, 'solid')));
  }

  /** Whether something changed that the page shows. */
  function changed(place) {
    const now = JSON.stringify(place), was = before;
    before = now;
    if (place?.moved && !S.place?.moved) toast(place.server ? `Your files are on ${place.at === place.ours ? 'the server of Avila Labs' : address(place.server)} now` : `Your files are on this ${IT} now`);
    if (place?.at !== S.place?.at) looked = 0;
    if (place?.at !== S.place?.at || place?.notes !== S.place?.notes) [full, asked] = [null, 0];
    return now !== was;
  }

  /** What Computers says about the connection. */
  const connection = () => (away() ? `Your files are on ${ours() ? 'the server of Avila Labs' : `your server at ${address(is().server)}`}. It can’t see your files or their names. It can see your IP address and when you connect.`
    : `Nothing leaves this ${IT}. ${Phone ? 'Drive' : 'A program on this computer'} stores everything encrypted.`);

  return { can, away, status, says, section, sheet, entry, first, chosen, stranger, changed, connection, address, taken, left, mind, pretend, pretendFull, noted };
})();
