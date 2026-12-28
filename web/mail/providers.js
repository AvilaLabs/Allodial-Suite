// What Mail knows about providers. The steps are from their own help pages.
'use strict';

Mail.providers = {
  gmail: {
    name: 'Gmail', ends: /@(gmail|googlemail)\.com$/i, imap: { host: 'imap.gmail.com', port: 993 }, smtp: { host: 'smtp.gmail.com', port: 465 },
    steps: ['Turn on 2-Step Verification in your Google Account, if it isn’t on yet.', ['Open ', 'https://myaccount.google.com/apppasswords', ' and sign in.'], 'Give it a name, such as Allodial Mail, and choose Create.', 'Copy the 16 letters into the field below.'],
    note: 'Google doesn’t offer app passwords with Advanced Protection, with only security keys as the second step, or if a workplace or school has turned them off.',
  },
  icloud: {
    name: 'iCloud', ends: /@(icloud|me|mac)\.com$/i, imap: { host: 'imap.mail.me.com', port: 993 }, smtp: { host: 'smtp.mail.me.com', port: 587, later: true },
    steps: ['Turn on two-factor authentication for your Apple Account, if it isn’t on yet.', ['Open ', 'https://account.apple.com', ' and sign in.'], 'Go to Sign-In and Security, and then to App-Specific Passwords.', 'Make a new one and copy it into the field below.'],
    note: 'The address has to be the one from iCloud, and not another one that you sign in to Apple with.',
  },
  yahoo: {
    name: 'Yahoo', ends: /@(yahoo\.[a-z.]+|ymail\.com|rocketmail\.com)$/i, imap: { host: 'imap.mail.yahoo.com', port: 993 }, smtp: { host: 'smtp.mail.yahoo.com', port: 465 },
    steps: [['Open ', 'https://login.yahoo.com/account/security', ' and sign in.'], 'Go to External connections and choose Create app password.', 'Give it a name, such as Allodial Mail, and choose Generate password.', 'Copy it into the field below.'],
    note: 'Yahoo doesn’t offer app passwords for every account.',
  },
  other: { name: 'Another one', steps: ['Your provider’s help pages have the names of its servers for IMAP and SMTP.', 'Use the password of your mail. If you sign in there with a second step, you need an app password, which you make in your account there.'] },
};
/** The provider of an address, if it is one of them. Outlook.com only lets programs in that Microsoft has registered. */
Mail.providerOf = (mail) => (/@(outlook|hotmail|live|msn)\.[a-z.]+$/i.test(mail) ? 'outlook' : Object.keys(Mail.providers).find((k) => Mail.providers[k].ends?.test(mail)) ?? 'other');

/** Finds the account with these servers. Tries the usual names if they aren't given. */
Mail.connect = async (workers, { mail, pass, imap, smtp, user }) => {
  const kind = Mail.providerOf(mail), known = Mail.providers[kind], host = mail.slice(mail.lastIndexOf('@') + 1), who = user || mail;
  // It is shown in groups of four, and the spaces don't belong to it.
  if (kind === 'gmail' && /^(\s*[a-z]){16}\s*$/i.test(pass)) pass = pass.replace(/\s/g, '');
  pass = pass.trim();
  const at = (h, port) => ({ host: h, port, ...(port === 143 || port === 587 ? { later: true } : {}) });
  const ins = imap ? [imap] : known?.imap ? [known.imap] : [at(`imap.${host}`, 993), at(`mail.${host}`, 993)], outs = smtp ? [smtp] : known?.smtp ? [known.smtp] : [at(`smtp.${host}`, 465), at(`smtp.${host}`, 587), at(`mail.${host}`, 465), at(`mail.${host}`, 587)];
  const each = async (list, f) => { let first; for (const s of list) try { await f(s); return s; } catch (e) { first ??= e; if (e.kind === 'login') throw e; } throw first; };
  // iCloud asks for the name in front of the @ here, and takes the whole address for sending.
  let name = who;
  const id = `new ${Mail.ui.token(4)}`, enter = async (s) => { await workers.line('connect', { id, server: { ...s, user: name, pass } }); await workers.line('leave', { id }); };
  let into;
  try { into = await each(ins, enter); } catch (e) { if (kind !== 'icloud' || e.kind !== 'login') throw e; name = mail.split('@')[0]; into = await each(ins, enter); }
  const out = await each(outs, (s) => workers.line('send', { server: { ...s, user: who, pass }, test: true }));
  return { mail, pass, user: name, ...(name !== who ? { smtpUser: who } : {}), imap: into, smtp: out, kind };
};
