# Allodial Mail

The email program of Allodial Suite. You connect the email you have, from Gmail, iCloud, Yahoo or any other provider with IMAP and SMTP, and
read and write it here. The calendar is a tab in it.

Your own computer talks to the provider. Nobody at Allodial can read your mail, since the host only gets encrypted copies of it, as of every
file in Drive. The provider still sees your mail, as it does with any other program, and Mail says so on its first page.


## The parts

| File | Where it runs | What it does |
| --- | --- | --- |
| `mail/` | WebAssembly | TLS, taking IMAP answers and mails apart, cleaning HTML and CSS, writing mails |
| `engine.js` `line.js` | a worker | the login, the connection, IMAP and SMTP |
| `engine.js` `words.js` `reader.js` | another worker | reads mails, which come from strangers |
| `words.js` | the page too | cuts a text into words for the search |
| `files.js` | the page | the files, and how two versions of them are merged |
| `workers.js` | the page | starts the workers, and stops one that takes too long |
| `box.js` | the page | everything that is in the files, in the memory, with conversations and the search |
| `sync.js` | the page | keeps the files and the providers in step, and sends |
| `ui.js` `signs.js` `rich.js` `providers.js` | the page | menus and notes, warnings about senders, text with formatting, what is known about providers |
| `letter.js` `compose.js` `setup.js` `mail.js` | the page | one mail, writing, connecting and settings, and the whole program |
| `drive.js` | the page | its place in Drive |
| `page.js` | the page | Mail alone, with files in the memory only, for trying it out |

The page loads `art.js` and then `words.js`, `files.js`, `workers.js`, `box.js`, `sync.js`, `ui.js`, `signs.js`, `rich.js`, `providers.js`,
`letter.js`, `compose.js`, `setup.js`, `mail.js` and `drive.js` in this order, and `style.css` before `mail.css`. If the calendar is there, its
scripts come first. Without it Mail has no tab for it and shows no invitations.

`web/build.sh` also runs `mail/build.sh`, which makes `web/mail/engine.wasm`. It isn't kept in git, so it has to be built before a program that has the page inside. The
workers have nothing from outside in them but `rustls`, `ring` and the list of authorities in `webpki-roots`.


## The connection

A page can't open a connection to a mail server, so the local program passes the bytes along. TLS begins in the worker and ends at the
provider, and the local program sees the name of the server and scrambled bytes.

- The certificate is always checked against the authorities that browsers trust. Nothing in Mail can turn that off, and there is no way to
  connect without TLS. A server that has nothing better than TLS 1.1, or none at all, gets a plain message.
- On ports 143 and 587 the connection begins without TLS. The only words that go out before it are `CAPABILITY`, `EHLO`,
  `STARTTLS`, `LOGOUT` and `QUIT`, and
  whatever the server said before TLS is thrown away.
- Randomness comes from `crypto.getRandomValues`. If that fails, everything stops.

The local program can't be used for anything else. It answers only its own page, by `Host` and `Origin`. It connects only to the ports 993, 465,
587 and 143, and only to addresses that everybody on the internet can reach. It looks at the address after the name was looked up, and connects
to that same address. It lets through nothing but TLS records and the few words above. There are at most 12 connections for a window, 8 windows and
60 new connections in a minute, and a window that is silent for 90 seconds is closed. The desktop app does the same with its own address scheme.

The worker with the connection has the login of the mail account and nothing else of Drive. The worker that reads mails can't connect to
anything and never sees a login. If one mail keeps it busy for more than 15 seconds it is stopped, a new one begins, and that mail is shown
as one that can't be read.

A test build of both, with the feature `tried`, trusts an authority made for the tests and may reach this computer. It is never given out.


## Reading what strangers send

HTML is cleaned by a list of what is allowed, in `html.rs` and `css.rs`. What isn't on the list goes. Links stay if they begin with
`http`, `https` or `mailto`. The result is shown in a frame with `sandbox` and without `allow-scripts`, and with rules of its own that allow no
loading at all, so a mistake in the cleaning isn't enough to run or load something.

Nothing is ever loaded from outside. If a mail wanted to, it says so in a line. Pictures inside a mail are shown. An attachment is opened by its
ending and not by what the sender calls it. Pictures, PDF files and text are shown, and anything else can only be saved.

Mail warns if a name has another address in it, if somebody has your name, if somebody you know writes from a new address elsewhere, if an
address has letters that look like others, if an answer would go somewhere else, if the provider says that the check of the sender failed, and
if a link says one address and leads to another. No warning doesn't mean that a mail is genuine, and Mail never says so.


## What goes out

A mail has `From`, `To`, `Cc`, `Date`, `Subject`, `Message-ID`, what is needed to belong to a conversation, and its contents. It doesn't name the
program or the computer, the time is in UTC, and the `Message-ID` is random. `Bcc` only goes to the server as a receiver.

A mail waits for some seconds, 10 if you don't choose others, and can be taken back until then. It is written down before anything goes out. If the
connection breaks right after the text was sent, nobody can know if the server took it. Mail then looks for it in the folder for sent mail, and if
it isn't there, it tells you and leaves the choice to you instead of sending it twice.

Sending later needs Mail to be open at that time on the computer where it was written, and Mail says so where you choose it.


## Staying in step

What you do counts at once, also without a connection. It is kept as a wish, such as "read" or "in the bin", and goes to the provider as soon as there is
a connection. A wish is gone when the provider has it. Undoing makes a wish that goes back.

The newest mails come first, and older ones after them. Mail asks the provider to tell it about news at once (IDLE). It looks at what changed
with CONDSTORE if the provider has that, and compares the flags otherwise. Files larger than 200 KB stay at the provider until you open them.

| Provider | What is different |
| --- | --- |
| Gmail | Labels instead of folders. Mail reads All Mail, Junk and the bin, so that nothing comes twice. Archiving takes the label of the inbox away. A sent mail is put into Sent by Gmail itself. |
| iCloud | Signs in with the name before the @ for reading, and with the whole address for sending. SMTP is on port 587. |
| Yahoo | Few connections at once, and sometimes no answer for a while. Mail waits longer each time. |
| Others | Mail finds the folders by what the server says about them, and then by usual names. It copes without MOVE, UIDPLUS, IDLE and CONDSTORE. |

Outlook.com needs a sign-in for which Microsoft has to register the program. It is shown as coming later. So are an inbox of your own, and
deleting from the provider what is safe here.


## The files

All files end in `.almail`. They are in one folder, which is called Mail at first and can be renamed or moved.

| File | What is in it |
| --- | --- |
| `Accounts.almail` | the accounts with their logins, the settings, and your answers to invitations |
| `State.almail` | the folders, and where each mail is, with its flags |
| `Changes.almail` | what changed since `State` was written, and the wishes |
| `Drafts.almail` | drafts, and mails on their way out |
| `New <computer>.almail` | mails that came last, one file for each computer |
| `Mail <id> letters.almail` | up to 2,000 mails or 10 MB, packed |
| `Mail <id> list.almail` | what the list shows of them, and their words for the search |
| `Draft <id> <token>.almail` | a file attached to a draft |

One file for all mail would have to be stored again with each new mail. One for each mail would be tens of thousands of files. In this set a
new mail or a mark writes one small file. `Changes` goes into `State` when it is larger than 48 KB, `New` becomes a pack at 256 KB, and
small packs are put together into larger ones now and then. The list is apart from the letters, so that Mail opens without reading the
letters.

### Format

A file begins with the 8 bytes `ALMAIL1\n`. Parts follow. Each has one byte that is 1 if the part is packed (raw deflate), its length
unpacked and its length in the file as 32-bit numbers with the highest byte first, and its bytes.

The first part is text in UTF-8. Its first line is JSON with the `kind`, which is `accounts`, `state`, `changes`, `drafts`, `letters`, `list`,
`fresh` or `part`. A pack also has `id`, `tier`, `by` and `made`. Each further line is a row with a name, a tab, a time in milliseconds, a tab and a value as
JSON. The rows are in the order of their names. `null` means that the row was deleted.

| Row | What it is |
| --- | --- |
| `a:<account>` | an account with `mail`, `name`, `user`, `pass`, `imap`, `smtp`, `sign` |
| `s:<name>` | a setting. `s:undo` is the time for taking a mail back, `s:apart` is 1 if there are no conversations, `s:c:<uid>` is an answer to an invitation |
| `f:<account>/<folder>` | a folder with its name, use and how far it was read |
| `p:<account>/<folder>/<uid>` | that a mail is there, with its flags and labels |
| `w:<mail>` | a wish |
| `d:<id>` `o:<id>` | a draft, and a mail on its way |
| `i:<account>` | which computer fetches older mail at the moment |
| `<mail>` in a pack | in `letters` where its bytes are, in `list` what the list shows, in `fresh` both |

A mail is called after its account and a digest of its headers and its length, or after the number that Gmail gives it. So two computers give it the
same name. Packed letters are the second part of `letters` and `fresh`. In `list` the second part has all words in order, one on a line, and
the third has the numbers of the mails for each word.

The host can't read any of this, but it sees when something is stored and how large it is. A new mail writes a small file, so while Mail is open
the host can guess when mail comes.

A file that isn't like this is refused with a message and left as it is. No part may be larger than 256 MB.

### Two versions at once

Rows are merged one by one. What only one side changed is taken. If both changed a row the later one counts, and a draft is then kept twice, so
nobody's words are lost. Both sides get the same bytes, whichever side merges. The files of a draft never change, and packs are only ever put together
from the same mails.

If two computers fetched the same mails at the same time, each has them in a pack of its own for a while. Each pack says which computer wrote it,
and a mail stays with the computer whose name comes first in order. The packs of the others are written again without it, or deleted when nothing else
is in them. The order is the same everywhere, so two computers that tidy up at the same moment can't each leave a mail to the other. A computer never
counts on the small file `New` of another one, since that one may be putting it into a pack at that moment. If in doubt, a mail is stored twice.
While a file can't be read, nothing is deleted.

Versions before this rule could delete both copies when two computers tidied up at the same moment. They still can when both computers have such a
version, or one of them. Mail finds mails that have their place in a folder and are in no file, or whose text is missing, and fetches them from the
provider again after two minutes. What isn't at the provider any more can't come back that way, and Mail says so when you open such a mail.

### Deleting

A mail that you delete for good is gone from the list at once. Its text stays in its pack, which is encrypted like everything else, until the pack is written again without
it. That happens after a month at the earliest. Drive then treats the old pack like any deleted file, and keeps it for as long as you set there.

### What it costs

Measured in Node on a laptop with made-up mails, in which random bytes stand for the HTML that most mails have. Drive's own encryption comes on top of
the times.

| | 20,000 mails | 100,000 mails |
| --- | --- | --- |
| Files | 42 | 102 |
| Letters | 156.7 MB | 236.7 MB |
| Lists | 10.6 MB | 47.6 MB |
| State | 0.33 MB | 1.7 MB |
| Written while fetching all | 169.2 MB | 327.1 MB |
| Opening | 0.58 s | 2.8 s |
| Memory after opening | 64 MB | 304 MB |
| Making the list of conversations | 20 ms | 89 ms |
| A new mail writes | 5 KB | 2 KB |
| One mark writes | less than 1 KB | less than 1 KB |
| Each of 200 saves with five marks writes | 9 KB | 9 KB |
| Each of 500 new mails one after the other writes | 149 KB | 140 KB |
| The first search | 144 ms | 452 ms |
| Further ones | 1 to 67 ms | 1 to 228 ms |
| Reading an old mail | 10 ms | 13 ms |

The mails of the second column are smaller, about 2.4 KB each. A new mail costs more as `New` grows, since the whole of it is written
each time.

Inside of Drive, a mailbox of 50,000 mails opens in about 150 ms, a letter in the search shows after about 4 ms, and the page then holds 73 MB. `PROGRAMS.md` says how that was measured.


## Putting it into a page

`Mail.open(element, shelf)` shows Mail in an element and returns `{ ready, save(), unsaved, close() }`. The shelf has

| Part | What it does |
| --- | --- |
| `store.me` | the name of this computer, the same in all its windows and different on every other computer |
| `store.list()` | all files, as `{ id, name, size, ver }` |
| `store.read(id)` `store.write(name, bytes, id)` `store.remove(id)` | one file. Without an `id`, `write` makes a new one, and it returns the `id` |
| `store.version(id)` | the version that was read or written last |
| `store.knows(id, ver)` | Mail has taken over this version, and the next `write` goes on from it. Optional, for a store whose files others write too. With it, `read` alone doesn't change what `write` goes on from |
| `store.on(f)` | calls `f` when something has changed, and returns how to stop that |
| `store.fetch(id)` | the bytes of any file that `files()` gave |
| `files()` | files that can go into a mail. Optional |
| `keep(name, bytes)` | saves an attachment. Optional |
| `calendar` | `read()`, `write(bytes)` and `open(element, { me, send, show })` of a calendar. Optional |
| `contacts` | `version()`, which is another one after a change, and `read()` with the bytes of all address books. Optional |
| `leave()` | goes back to where Mail was opened. Optional |

`write` has to say which version it goes on from, and whoever keeps the files has to call `Mail.merge` if there are two. In Drive that is `drive.js`.
`remove` leaves a file that somebody has written since Mail read it, and Mail reads it again.

In one window, taking over what was read, storing and tidying up happen one after the other. None of them waits for the host while it has its
turn, so a host that doesn't answer keeps nothing from being stored.

Names are suggested from Allodial Contacts while you write an address, with `Contacts.lookup`, if it is there. Mail also knows everybody you
have written to or heard from.

Only one window of a computer talks to the providers. The others follow through the files, as another computer would.


## Invitations

If a mail has an invitation, a card shows what it is about, whether you have something else at that time, and Yes, Maybe and No. The calendar
changes when you press one of them and never before. Answers of guests and events that were called off are written into the calendar in the
same way, only if you say so. An event that is in your calendar has a button that shows it there, whatever week it is in.


## What isn't there yet

- Sending later while the computer is off, since nothing but your own computers can send your mail.
- Drafts at the provider. They are in Drive, so your other computers have them, but a phone with another program doesn't.
- Rules, a note that you are away, and putting a mail off until later.
- Taking all mail out as one file. A single mail can be saved as `.eml`.
- Sealed or signed mail (OpenPGP, S/MIME). It is shown as it came.
- In the desktop app on Linux, keys that are pressed while the cursor is inside a mail don't reach Mail until you click beside it.


## Tests

```
cargo test -p allodial-mail                    the parsers, and 300,000 damaged inputs for each group of them
node web/mail/tests/files.mjs                  the files, merging and damage
node web/mail/tests/signs.mjs                  warnings about senders, and connecting
mail/build.sh tried                            what the tests below need
node web/mail/tests/line.mjs                   IMAP and SMTP against a small provider with the habits of the large ones
node web/mail/tests/order.mjs                  several computers that put away and tidy up at once, in many orders, with a stop after each step
node web/mail/tests/sync.mjs                   staying in step, being offline, two computers
node web/mail/tests/first.mjs                  the first page and connecting, in a browser
node web/mail/tests/use.mjs                    everyday use, with real keys and the mouse
node web/mail/tests/read.mjs                   printing, single mails, several accounts, a phone
node web/mail/tests/hostile.mjs                mails that want to do harm
node web/mail/tests/size.mjs 20000             what a large mailbox costs
cargo build -p allodial-drive --features tried
node web/mail/tests/real.mjs                   in the real Drive, with two computers
node web/tests/mail.mjs                        beside Calendar and Contacts in Drive
cargo build -p allodial-drive-app --features tried
xvfb-run -a python3 web/mail/tests/desktop.py  in the desktop app
```

No test connects to a real provider. The small one in `provider.mjs` only listens on this computer, with a certificate from an authority that is
made for the test. `SHOTS=folder` keeps pictures of the pages.
