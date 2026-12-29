// The first page, connecting an account, and the settings.
'use strict';

(() => {
const { pic, button, round } = Mail.ui, P = Mail.providers;
const link = (u) => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, u.replace(/^https:\/\//, ''));

Mail.Setup = {
  /** Two ways that count the same. The second isn't there yet, and says so. */
  first(app) {
    return h('div', { class: 'almail-first' }, app.shelf.leave ? Mail.ui.round('back', 'Back to Drive', () => app.leave(), '', { class: 'round almail-away' }) : null, h('div', {},
      h('h1', {}, 'Allodial Mail'),
      h('div', { class: 'almail-two' },
        h('button', { type: 'button', class: 'almail-choice', onclick: () => Mail.Setup.connect(app) }, pic('mail'), h('strong', {}, 'Connect your email'), h('span', {}, 'Gmail, iCloud, Yahoo or any other with IMAP. It stays at your provider, and you read and write it here.')),
        h('button', { type: 'button', class: 'almail-choice', disabled: true }, pic('inbox'), h('strong', {}, 'Create your own inbox'), h('span', {}, 'An address of your own, without another provider.'), h('em', {}, 'Coming later'))),
      h('p', {}, `${Mail.ui.touch() ? 'Mail talks to your provider directly, with nobody in between.' : 'Your computer talks to your provider itself.'} What is stored in Drive is encrypted with your key, so nobody else can read it there. Your provider still sees your mail, as it does now.`)));
  },

  connect(app, had = null) {
    let kind = null, box;
    const holder = h('div', {}), field = (name, props = {}) => { const input = h('input', { type: 'text', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', ...props }); return { input, el: h('label', { class: 'almail-ask' }, h('span', {}, name), input) }; };
    const choose = () => holder.replaceChildren(h('div', { class: 'ways' }, ['gmail', 'icloud', 'yahoo', 'other'].map((k) => h('button', { type: 'button', class: 'way', onclick: () => steps(k) }, h('strong', {}, k === 'other' ? 'Another provider' : P[k].name), h('span', {}, k === 'other' ? 'Any with IMAP and SMTP' : 'With an app password that you make for Mail'))), h('button', { type: 'button', class: 'way', disabled: true }, h('strong', {}, 'Outlook.com'), h('span', {}, 'Coming later. Microsoft only lets programs in that use its own sign-in.'))));
    const steps = (k, mail = '') => {
      kind = k;
      const p = P[k], name = field('Your name', { autocomplete: 'name' }), addr = field('Address', { type: 'email', inputmode: 'email' }), pass = field(k === 'other' ? 'Password' : 'App password', { type: 'password' }), said = h('p', { class: 'almail-why', role: 'alert' });
      const show = h('button', { type: 'button', class: 'quiet', onclick: () => { const on = pass.input.type === 'password'; pass.input.type = on ? 'text' : 'password'; show.textContent = on ? 'Hide' : 'Show'; } }, 'Show');
      pass.el.append(show);
      addr.input.value = had?.mail || mail; name.input.value = had?.name || '';
      const host = (n, port) => { const a = field(n), b = field('Port', { inputmode: 'numeric' }); b.input.value = port; return { a, b, el: h('div', { class: 'almail-server' }, a.el, b.el), get value() { const v = a.input.value.trim(), q = +b.input.value; return v ? { host: v, port: q, ...(q === 143 || q === 587 ? { later: true } : {}) } : null; } }; };
      const into = host('Server for IMAP', '993'), out = host('Server for SMTP', '465'), user = field('Name to sign in with, if it isn’t the address');
      if (k === 'other' && had?.imap) { into.a.input.value = had.imap.host; into.b.input.value = had.imap.port; out.a.input.value = had.smtp.host; out.b.input.value = had.smtp.port; }
      const servers = k === 'other' ? h('details', { open: !!had }, h('summary', {}, 'Servers'), h('p', { class: 'dim' }, 'If you leave these empty, Mail tries the usual names. The connection is always encrypted.'), into.el, out.el, user.el) : null;
      const go = button('Connect', () => run(), 'solid'), back = button('Back', () => (had ? box.close() : choose()));
      const run = async () => {
        const a = Mail.address(addr.input.value), pw = pass.input.value;
        if (!a) { said.textContent = 'This isn’t an address.'; addr.input.focus(); return; }
        if (Mail.providerOf(a) === 'outlook' && k !== 'other') { said.textContent = 'Outlook.com can’t be connected yet. Microsoft only lets programs in that use its own sign-in.'; return; }
        if (!pw) { said.textContent = 'The password is missing.'; pass.input.focus(); return; }
        const ports = [993, 143], sends = [465, 587];
        if (into.value && !ports.includes(into.value.port)) { said.textContent = 'The port for IMAP is 993 or 143.'; return; }
        if (out.value && !sends.includes(out.value.port)) { said.textContent = 'The port for SMTP is 465 or 587.'; return; }
        if (!had && app.box.accounts.some((x) => x.mail.toLowerCase() === a.toLowerCase())) { said.textContent = 'This account is connected already.'; return; }
        go.disabled = true; said.className = 'almail-why quiet'; said.textContent = 'Connecting';
        try {
          const found = await Mail.connect(app.workers, { mail: a, pass: pw, imap: into.value || had?.testImap, smtp: out.value, user: user.input.value.trim() });
          if (!box.isConnected) return;
          const id = had?.id || Mail.ui.token(3);
          const { id: _, t, ...keep } = had || {};
          app.box.keep('accounts', `a:${id}`, { added: Date.now(), ...keep, ...found, name: name.input.value.trim() });
          app.box.save().catch(() => {});
          pass.input.value = '';
          box.close();
        } catch (e) { said.className = 'almail-why'; said.textContent = e.message; go.disabled = false; }
      };
      holder.replaceChildren(h('ol', { class: 'almail-steps' }, p.steps.map((s) => h('li', {}, [s].flat().map((x) => (x.startsWith('https://') ? link(x) : x))))), p.note ? h('p', { class: 'dim' }, p.note) : '', h('form', { onsubmit: (e) => { e.preventDefault(); run(); } }, name.el, addr.el, pass.el, servers, said, h('div', { class: 'actions end' }, back, go), h('button', { type: 'submit', hidden: true })),
        h('p', { class: 'dim' }, `The password is stored encrypted in Drive, so your other ${Mail.ui.touch() ? 'devices' : 'computers'} have it too.`));
      if (!Mail.ui.touch()) (addr.input.value ? pass : name).input.focus(); // the steps are read first, and a keyboard would cover them
    };
    box = app.layer.dialog(had ? `Sign in to ${had.mail} again` : 'Connect your email', holder);
    box.classList.add('almail-setup');
    if (had) steps(had.kind && P[had.kind] ? had.kind : 'other'); else choose();
  },

  settings(app) {
    const { box, layer } = app, holder = h('div', { class: 'almail-settings' });
    const draw = () => {
      const undo = box.setting('undo', 10);
      holder.replaceChildren(
        ...box.accounts.map((a) => {
          const name = h('input', { type: 'text', 'aria-label': 'Your name' }), sign = h('textarea', { rows: 3, 'aria-label': 'Signature' }), keep = () => { const now = box.accounts.find((x) => x.id === a.id), { id, t, ...d } = now; box.keep('accounts', `a:${a.id}`, { ...d, name: name.value.trim(), sign: sign.value.replace(/\s+$/, '') }); };
          name.value = a.name || ''; sign.value = a.sign || '';
          name.addEventListener('change', keep); sign.addEventListener('change', keep);
          return h('section', {}, h('h3', {}, a.mail), h('p', { class: 'dim' }, app.stateOf(a.id).say), h('label', { class: 'almail-ask' }, h('span', {}, 'Your name'), name), h('label', { class: 'almail-ask' }, h('span', {}, 'Signature'), sign),
            h('div', { class: 'actions' }, button('Sign in again', () => { win.close(); Mail.Setup.connect(app, a); }), button('Disconnect', () => layer.ask(`Disconnect ${a.mail}?`, 'Its mail stays at your provider. What is stored of it in Drive is deleted, and drafts stay.', 'Disconnect', () => { app.disconnect(a.id); draw(); }))));
        }),
        h('div', { class: 'actions' }, button('Connect another account', () => { win.close(); Mail.Setup.connect(app); }, 'quiet edge')),
        h('section', {}, h('h3', {}, 'Sending'), h('label', { class: 'almail-ask' }, h('span', {}, 'Time to undo it'), h('select', { onchange: (e) => box.keep('accounts', 's:undo', +e.target.value) }, [5, 10, 20, 30].map((n) => h('option', { value: n, selected: n === undo }, `${n} seconds`))))),
        h('section', {}, h('h3', {}, 'Reading'), h('label', { class: 'almail-later on' }, h('input', { type: 'checkbox', checked: !box.setting('apart', 0), onchange: (e) => { box.keep('accounts', 's:apart', +!e.target.checked); app.shut(); app.redraw(); } }), h('span', {}, 'Keep mails and their answers together as conversations'))),
        h('section', {}, h('h3', {}, 'At your provider'), h('label', { class: 'almail-later' }, h('input', { type: 'checkbox', disabled: true }), h('span', {}, 'Delete from my provider once it’s safe here'), h('em', {}, 'Coming later'))));
    };
    draw();
    const win = layer.dialog('Settings', holder, [button('Done', () => win.close(), 'solid')]);
  },

  keys(app) {
    const K = [['c', 'Write a mail'], ['/', 'Search'], ['j  k', 'Next or earlier conversation'], ['Enter', 'Open it'], ['u', 'Back to the list'], ['x', 'Pick it'], ['e', 'Archive'], ['#', 'Move to the bin'], ['!', 'Junk'], ['s', 'Star'], ['r', 'Reply'], ['a', 'Reply to all'], ['f', 'Forward'], ['Shift I', 'Read'], ['Shift U', 'Unread'], ['v', 'Move to a folder'], ['l', 'Labels'], ['z', 'Undo'], ['Shift Z', 'Do it again'], ['g i', 'Inbox'], ['g s', 'Starred'], ['g t', 'Sent'], ['g d', 'Drafts'], ['g a', 'Archive'], ['g c', 'Calendar'], ['Ctrl P', 'Print'], ['Ctrl Enter', 'Send']];
    const box = app.layer.dialog('Keys', h('dl', { class: 'almail-keys' }, K.map(([k, n]) => h('div', {}, h('dt', {}, k.split(/ +/).map((x) => h('kbd', {}, x))), h('dd', {}, n)))), [button('Close', () => box.close(), 'solid')], { wide: true });
  },
};
})();
