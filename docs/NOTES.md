# Allodial Notes

The notes of Allodial Suite. One file is one board with many notes. It lives in `web/notes/` and does what [PROGRAMS.md](PROGRAMS.md) asks
of a program. Open `web/notes/index.html` in a browser to try it without Drive.

| File | What it does |
| --- | --- |
| `format.js` | the file, and its shape in memory |
| `merge.js` | puts the edits of two versions into one |
| `edit.js` | every change to a note or a board, as plain functions |
| `find.js` | which notes are shown, finding, and when a reminder is due |
| `convert.js` | Google Keep, Markdown, HTML and text, and how pictures are made smaller |
| `../shrink.js` | makes pictures smaller in a worker, since on a page encoding one can wait a second for the page to be idle |
| `draw.js` | cards, lines and drawings as elements |
| `board.js` | the cards in their columns, and moving them |
| `writer.js` | the open note |
| `pen.js` | the sheet to draw on |
| `ui.js` | everything around the cards, undo and saving |
| `index.html`, `page.js`, `page.css` | the page of its own |

Everything up to `convert.js` also runs in Node. The files are loaded in the order of this table.


## Writing

Any letter that you type on the board begins a new note. Escape closes it, and it is kept and saved. A note with nothing in it isn't kept.

A note has a title, lines, pictures and drawings. A line can be text, a heading, or an item of a bulleted, numbered or tick list, and items can be
indented five times. Ticked items are shown below the others, but keep their place, so an item that you untick goes back to where it was. Ticking an item ticks
what is indented under it.

At the start of a line, `[] `, `- `, `1. `, `# ` and `## ` make a list or a heading. `**bold**`, `*italic*` and `~~struck~~` work while you type, and an
address becomes a link. All other keys are under More, Keys.

Ctrl+F in an open note finds words in it. It looks in the title and in all lines, ticked items that are folded away too, and ignores capitals and
accents. If the words that you type aren't there one after the other, each of them is looked for by itself. Enter and F3 go to the next place, and with
Shift to the one before. Escape closes the bar and leaves the cursor behind the place. If you open a note out of a search on the board, its words are
marked already. The browser paints the marks over the text, so they are never in the note or in the file.

Undo works for everything. While a note is open it goes back word by word, and after it is closed all that was done in it is one step.


## Reminders

A reminder is a day and a time as they stand on the clock, so nine in the morning stays nine in the morning when you travel. It can come again every day, week,
month or year. What is due stands on top of the board. Notes can only show this while the board is open, and it says so where you set the time. It never
asks to send you notifications, as a page that is closed couldn't send any.


## The file

An `.alnotes` file is lines of JSON in UTF-8, then an empty line, then the bytes of the pictures one after the other. The first line is about the
whole board, and every line after it is one note, in the order of the board.

```
{"alnotes":1,"labels":[["l1","Home"]],"seen":{"gx4k2m7qpz":3},"pics":[["p1","image/jpeg",51200]]}
{"id":"a","title":"Shopping","body":[["x1","Milk",{"is":"check"}],["x2",["Bread, ",["dark",{"b":1}]],{"is":"check","in":1,"done":1}]],"color":"sand","labels":["l1"],"pin":1,"made":1766900000000,"at":1766900000000}
{"id":"b","body":[["y1","Call the plumber"]],"remind":{"at":"2027-01-04T09:00","every":"week"},"media":[{"pic":"p1","w":1280,"h":853,"alt":"The tap"}]}
{"id":"c","media":[{"draw":"d1","w":1000,"h":620,"strokes":["blue 4 60 470 26 5 26 3"]}],"away":1}
```

- **id** is given once and never changes. Ids are up to 64 letters, digits, dots, dashes and tildes.
- **body** is a list of lines. Each has an id, its text, and what it is if it isn't plain text: `is` (`h1`, `h2`, `bullet`, `number`, `check`), `in` from 1 to 5, and `done`.
- **Text** is a string, or a row of parts, each a string or a string with its look. A look has `b`, `i`, `u`, `s` and `link` (http, https and mailto).
- **media** are pictures and drawings. A stroke is its color, its width, where it starts, and how far each point is from the one before.
- **color** is a name (`rose`, `clay`, `sand`, `moss`, `sea`, `sky`, `iris`, `stone`), so it can look right in light and in dark.
- **pin** and **away** say that a note is pinned or in the archive. **gone** is when it was put in the trash. 30 days later it is deleted, when the board is opened.
- **remind** has `at`, `every` (`day`, `week`, `month`, `year`) and `done`.
- **made** and **at** are when the note was made and last written in, in milliseconds.
- **pics** in the first line gives the id, the type and the length of each picture. PNG, JPEG, GIF and WebP are taken. A picture that no note shows isn't written.
- **seen** says which edits this version has in it. See below.

The same board always gives the same bytes. What isn't allowed is left out when a file is read. Fields, kinds of lines, colors and whole lines that this
version doesn't know stay in the file and aren't shown. A file with a higher number in `alnotes` isn't opened. A file that is cut off isn't opened either and says why.
An empty file is an empty board.


## Size

Every save stores the whole file, so it is kept small. Pictures are drawn again with at most 1,280 pixels on the longer side, usually well below 320 kB.
That also removes where and with what they were taken. Notes says so the first time. A board can have 16 MB, and then it asks you to use another one.
A larger limit would cost you more than it gives. At 16 MB, Drive already saves only every two minutes while you write, and an hour of writing
stores about 480 MB.
Not read are files with more than 50,000 notes, or with a note of more than 20,000 lines or two million letters.

A board of 2,000 notes opens in about 460 ms, a letter shows after about 19 ms, and the page then holds 18 MB. `PROGRAMS.md` says how that was measured.


## Merging

`merge(base, one, other)` works for each note, and within a note for each line and letter.

- Checklist items are merged one by one. One side can tick an item while the other one changes its words or moves it.
- If both write in the same line, both texts are there.
- A note that one side deleted and the other one went on with stays, with the edit. The same is true for one in the trash.
- Title, labels, pictures and the strokes of a drawing are merged by themselves, and so are color, pin, archive and reminder.
- If both change the same setting, the one with the lower bytes wins, so every computer decides alike.
- A label with the same name gets the same id on every computer, so it isn't there twice.

While a board is open, `changed` needs to know what the other version was made from. For that, each opening of the file has a random name in `seen`, with
the number of times that it saved something new, as in Docs. The name starts with the day. Only the newest 200 names are kept.


## In and out

Notes come from a Google Keep takeout as a zip file, or from its JSON and HTML files, with colors, labels, pins, archive, trash, times and pictures.
Reminders aren't in a takeout. Markdown, text and HTML files become one note each. The same takeout can be brought in again, and only what isn't on
this board yet is added.

A takeout can be as large as it wants. Only the list of what is in it is read first, and then the files of the folder Keep one by one, so photos and mail in the same
zip don't matter. If it came in several parts, choose all of them together, as a picture can be in another part than its note. If the notes are more than fits
on a board, Notes says how large they are and asks. They can go on several boards, the newest first, or come in without their pictures. The other
boards are put beside this one, and Undo takes back only what came onto this board. At most 320 MB of pictures come in at once, after they were made
smaller. Pictures over that, those that aren't in the takeout and those of more than 80 MB are left out and counted. A zip that wasn't downloaded to the end
and a `.tgz` file aren't read, and Notes says what to do instead.

A board can be saved as one Markdown file without pictures, or as a zip with a Markdown file for each note and the pictures beside them. In the zip, color,
labels, times and the reminder stand at the top of each file, and Notes reads them again. Drawings go out as SVG and don't come back in. What is in the trash is left out.

If Docs is there, a note can be copied into a new document. The drawings in it are left out.


## Tests

In `web/notes/tests/`, each run with plain `node`. Those that need a browser start a headless one of their own.

| Test | What it checks |
| --- | --- |
| `merge.mjs` | many random edits on both sides, in both orders |
| `together.mjs` | two to four windows that write at once |
| `convert.mjs` | the file, Keep, Markdown, HTML and text, in and out, hostile and damaged files, changes to lines, finding and reminders |
| `write.mjs` | writing with real keys, lists, moving items, input methods, pasting and undo |
| `board.mjs` | moving cards with mouse, finger and keys, places, labels, finding, reminders and a narrow window |
| `find.mjs` | finding in an open note |
| `media.mjs` | pictures, drawing, a takeout and a zip |
| `takeout.mjs` | a takeout that is larger than one board |
| `sync.mjs` | versions from another computer while you type, saving that fails, closing and old versions |
| `drive.mjs` | a board inside of Drive, with its made-up files |
| `speed.mjs` | how fast a board with 2,000 notes is |


## What is missing

- Nothing reminds you while the board is closed.
- A note can't be shared by itself, only the board as a file.
- No recordings, no text from pictures, and no reminders at a place.
- Drawings have no shapes and can't be made larger. Drawing needs a mouse, a pen or a finger.
- If two people work on the same words at once, a word can now and then be there twice.
- If a takeout went on several boards and you bring it in again, Notes only knows the notes on the board that is open.
- On a card, only the start of a long note is shown.
- It was never used on a real phone or with a screen reader.
