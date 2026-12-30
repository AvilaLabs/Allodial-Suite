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


## What you see

There are four views, a day, a week, a month and a list. On a phone the week is three days, and the month has the chosen day below it. The calendar follows the
size of the element that it is in, not the size of the window, so it also fits into a small tab.

You add an event by drawing it, by clicking a free place, or by typing into New. New understands plain words in English, such as "lunch with Ana friday 12:30 to
14:00 at Café Nord" or "rent on the last of every month". It shows what it understood before anything is kept.

You move an event by dragging it, and make it longer or shorter at its ends. Escape puts it back. With a finger, hold it first. Every edit can be undone, and
redone, until the calendar is closed. The wheel and the trackpad only scroll.

| Keys | |
| --- | --- |
| C | a new event |
| T, N, P, G | today, later, earlier, go to a day |
| D, W, M, A | day, week, month, list |
| / | search |
| Arrows, Enter | choose a place, and add an event there |
| Tab | go through the events |
| E, Del | edit, delete |
| Alt with arrows | move the event |
| Alt and Shift with arrows | make it longer or shorter |
| Ctrl+Z, Ctrl+Shift+Z | undo, redo |

Keys only count while the calendar has the focus, and it keeps those that it uses. Its menus, dialogs and messages stay inside its element. While it prints there is a
sheet beside the page, which is gone right after.

**Reminders** show inside the calendar while it is open, and also as messages of the system if you turn that on and the browser allows it. The setting is only
offered as on after one such message really came up. When no calendar is open nothing can remind you, and it says so where you set them.


## The file

UTF-8, one JSON object on each line, and a line break after every line. The first line is about the whole file, then come the calendars, then the events, then the lines
that this version doesn't know. Calendars and events are sorted by name. The same content always gives the same bytes.

```
{"alcal":1,"clock":24,"seen":{"202612289hou3":1}}
{"cal":"home","name":"My calendar","color":"green"}
{"id":"a","cal":"home","title":"Run","at":"2027-01-04T09:00","to":"10:00","zone":"Europe/Berlin","repeat":"FREQ=WEEKLY","changed":{"2027-01-11":{"place":"Park"}}}
```

**The first line.** `alcal` is the version. All others can be left out, and then the calendar does what is usual where you are.

| Part | What it is |
| --- | --- |
| `home` | the calendar that new events go into |
| `first` | the day a week begins on, 0 for Sunday |
| `clock` | 12 or 24 |
| `work`, `days` | working hours as two minutes of the day, and the days they are on |
| `weeks` | `true` to show the numbers of the weeks |
| `zone`, `beside` | a fixed time zone, and a second one to show beside it |
| `long`, `remind` | how many minutes a new event takes, and its reminders |
| `seen` | which openings of the file have saved how often, for merging |

**A calendar** has `cal` (its name in the file), `name`, `color`, `about`, `order`, `remind`, and `off` if it is switched off.

**An event** has

| Part | What it is |
| --- | --- |
| `id`, `uid` | its name in the file, and its UID elsewhere if that is another one |
| `cal`, `title`, `place`, `notes`, `link` | text |
| `at`, `to` | `2027-01-04` for whole days, the last one included, or `2027-01-04T09:00`. `to` is only the clock if it is on the same day |
| `zone`, `toZone` | the time zone it begins in, and the one it ends in if that is another. Without a zone it is at that time wherever you are |
| `repeat` | an RRULE of iCalendar |
| `skip`, `also` | dates taken away from a repeating event, and dates added |
| `changed` | single dates that are different, each with only what is different. `null` means that it has none, though the others do |
| `part` | `true` if only single dates of a repeating event are known, as when you are invited to one of them |
| `color`, `free`, `secret`, `remind` | a color of its own, `true` if it doesn't make you busy, `private` or `confidential`, and minutes before |
| `by`, `guests`, `mine` | who made it, who is invited with their answers, and your own answer |
| `state`, `seq`, `stamp` | `cancelled` or `maybe`, how often it was changed, and when for the last time |
| `more` | lines of iCalendar that the calendar doesn't know, kept for writing them out again |
| `others` | what another computer wrote at the same time, until you choose |

A single date of a repeating event is named by the day it would have been on, also after it was moved. A time that is there twice when the clocks go back
ends in `~` if it is the second one.

What isn't known is kept and written again. A file of a newer version isn't opened, and it is left as it is.


## Merging

`merge` compares each side with what both came from, part by part.

* Different events, and different parts of one event, all count. The four parts of the time belong together.
* If both sides changed the same part, one of them counts, the same one on every computer, and the other is kept in `others`. The event shows both and you choose.
* Guests merge one by one, and the later answer of a guest counts.
* Single dates of a repeating event merge each on their own. If all of them moved on one side, a date changed on the other side goes along.
* What one side deleted and the other changed stays.


## Time zones and repeating

An event keeps the time on the wall and its zone. Nine o'clock in Berlin stays nine o'clock there when the clocks change, and somebody in India sees it move. If a country
changes its rules, the event stays at its time on the wall. A birthday is a day and never moves to another one. The zones are those of the browser.

If the clocks go forward over a time, an event at that time is as much later. 2:30 is then at 3:30. If they go back and a time is there twice, the form asks which one.

You can change or delete one date, this and all later ones, or all. Single dates that you changed or deleted before stay as they are.


## Files in and out

It reads .ics files, and zip files with such files in them as Google gives them out. It understands the time zones of Google, Apple and Outlook, also those with names of
their own and those that a file describes itself. First it says what is in the file and asks where that goes. After it, it says how many came in and what didn't. An
event that is there already isn't added twice, and one undo takes everything back.

Guests, links of calls and reminders come in too. Lines that it doesn't know are kept and written out again. Some things don't stay

* when an event was entered and last changed (`CREATED`, `LAST-MODIFIED`)
* the notes as HTML, if there are notes as text beside them
* tasks and journals, which it counts as left out.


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
What `open` gives back also has `show(uid)`, which goes to an event and opens it, and `goTo(milliseconds)`. With `show: uid` among the options it does that at once.


## Tests

`node web/calendar/tests/run.mjs` runs all of them, and takes a minute or two. Those in a browser use a headless one with a folder of its own.

| Test | What it tries |
| --- | --- |
| `time` | every zone around every change of its clocks, and rules against a slow and simple count |
| `merge` | thousands of random edits on two and three sides, in both directions, and damaged files |
| `ics` | files as Google, Apple and Outlook write them, there and back, and what libical makes of ours |
| `post` | invitations, answers, cancellations, and strangers |
| `words` | what somebody types |
| `book` | every change to one, later or all dates, and random histories undone and done again |
| `hard` | what people often lose in other calendars |
| `mouse` `form` | dragging, keys and the form |
| `keep` | saving, a save that fails, and another computer that saves meanwhile |
| `inside` | as a tab in another program, with guests |
| `touch` | a phone and fingers |
| `more` | files, printing, reminders, settings, hostile text and 10,000 events |
| `look` | only makes pictures, with `SHOTS=folder` |


## What is missing

* Reminders while no calendar is open.
* Calendars that are followed from an address, or shared with other people. Nothing here connects to anything.
* A list of what was deleted. After the calendar is closed, a deleted event is only in the earlier versions that Drive keeps.
* Tasks.
* Plain words in other languages than English. The names of days and months do follow your language.
* Finding a time that suits several people.

A calendar with 5,000 events opens in about 250 ms, a letter in the search shows after about 7 ms, and the page then holds 16 MB. `PROGRAMS.md` says how that was measured.
