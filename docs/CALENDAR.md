# Allodial Calendar

The calendar of Allodial Suite. One file holds somebody's calendars and everything in them, and ends in `.alcal`. It does what
[PROGRAMS.md](PROGRAMS.md) asks of a program, and has a page of its own, `web/calendar/index.html`.

It is one calendar that opens in two places, as a program of its own and as a tab in Allodial Mail. It needs no email account.


## The parts

| File | What it does |
| --- | --- |
| `time.js` | days, clocks and time zones |
| `repeat.js` | which days a repeating event falls on |
| `file.js` | the file, and how two versions of it are merged |
| `ics.js` | iCalendar files, in and out |
| `post.js` | invitations and answers, for Mail |
| `words.js` | what somebody typed, such as "lunch friday 12:30" |
| `book.js` | an open file, edits that can be undone, and searching |
| `ui.js` `views.js` `form.js` `calendar.js` | what you see |
| `sample.js` `page.js` | the page of its own |

Everything down to `book.js` also runs in Node. A page loads `art.js` and `zip.js` first and then these in the order of the table, and
`style.css` before `calendar.css`.


## For Mail

None of these touches the page, the network or the file by itself. They take text or bytes and give text or bytes. Nothing goes into the calendar because
an email arrived. Mail shows what it is and what would happen, and somebody says yes first.

**`Calendar.invitation(ics)`** takes the bytes or the text of a `text/calendar` part and says what is in it, or gives `null` if it isn't one that can be read.
The text comes from a stranger, so show all of it as text.

```js
{
  kind: 'invitation',   // or 'change', 'cancellation', 'answer', or 'event' if it was only sent along and nobody asks for an answer
  uid, seq,             // which event it is, and how often it was changed
  title, place, notes,
  day: false,           // true if it is for whole days
  from, to,             // milliseconds, as from Date.now(). For whole days it is midnight here, and `to` is the end of the last day
  when: 'Fri 1 January 2027, 12:30 to 14:00',  // ready to show, in the time zone of this computer
  repeats: 'Every week on Friday',             // or ''
  date: null,           // if it is about a single date of a repeating event, that date
  by: { mail, name },   // who invites, or null
  guests: [{ mail, name, answer }],            // 'yes', 'maybe', 'no' or 'open'
  who: null,            // for an answer, { mail, name, answer, words }
  events: [...],        // for the functions below
}
```

**`Calendar.answer(invitation, me, 'yes' | 'maybe' | 'no', words)`** gives the .ics text that goes back to `invitation.by.mail`. `me` is `{ mail, name }`. `words`
can be left out. Send it as `text/calendar; method=REPLY; charset=utf-8`.

**`Calendar.invite(event, me, guests)`** and **`Calendar.cancel(event, me, guests)`** give the .ics text for guests. `event` comes from `options.send` below or from
`Calendar.event(bytes, uid)`. `guests` are `{ mail, name }`, and if they are left out the ones in the event are taken. Send them as `method=REQUEST` and `method=CANCEL`.

**`Calendar.withInvitation(bytes, invitation, answer, { sender, me })`** says what would happen, and has the new file with it. `answer` is `'yes'`, `'maybe'`, `'no'` or
`null` for not answered yet. `sender` is the address the email really came from, as far as Mail knows, and `me` is `{ mail, name }`.

```js
{
  does: 'add',          // or 'change', 'cancel', 'answer', 'nothing'
  why: null,            // if nothing, 'same', 'older', 'stranger', 'unknown' or 'broken'
  sure: true,           // false if the sender isn't who the invitation says it is from, or if Mail didn't say who the sender is
  say: 'This moves “Lunch” to Fri 1 January 2027, 13:00 to 14:00.',   // one or two sentences to show before somebody says yes
  before, after,        // { title, when, repeats, place } of the event now and then, or null
  bytes,                // the new file, or null if nothing would change
}
```

An event is found by its UID. An older version never takes the place of a newer one. Only who made an event can change or cancel it, and only a guest can
answer for themselves. What somebody else sends about it has `why: 'stranger'` and no bytes.

**`Calendar.free(bytes, from, to, { except })`** says whether you are free between two times in milliseconds. `except` is the UID of an event that
doesn't count, such as the invitation itself.

```js
{ free: false, busy: [{ title, from, to, when }], days: [{ title, when }] }   // `days` are whole days, such as a holiday, and don't make you busy unless they say so
```

**`Calendar.event(bytes, uid)`** gives one event of a file, or `null`.

**`Calendar.open(element, file, options)`** works as in every program. For the tab in Mail, `options` can also have

```js
{
  me: [{ mail, name }],           // the addresses of the person, the usual one first
  send({ method, ics, to, subject, text, event }),   // opens an email with this in it. Nothing is sent before somebody presses Send there
}
```

Without `send`, the calendar says that it can't write to guests itself, and offers the invitation as a file.
What `open` gives back also has `show(uid)`, which goes to an event and opens it, and `goTo(milliseconds)`.
