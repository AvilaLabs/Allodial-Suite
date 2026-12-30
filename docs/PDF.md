# Allodial PDF

Shows PDF files, and lets you fill them in, write on them, put their pages in order and take things out of them for good. A file stays an
ordinary `.pdf` in Drive, and any other program opens what comes out. It is the program for those files in Drive, as
[PROGRAMS.md](PROGRAMS.md) describes, and it also has a page of its own, `web/pdf/index.html`.

Everything happens on your computer. Nothing is uploaded or fetched, and nothing that is in a file is ever run.

It doesn't sign. A place for a signature is shown, and the program says that it can't be filled in here. If a file is signed digitally
already, you are told before the first change that the signature no longer holds afterwards. The program doesn't check signatures.


## The parts

| File | What is in it |
| --- | --- |
| `base.js` `names.js` | Limits, bytes, unpacking, and the names and widths of letters |
| `parse.js` `write.js` | The objects of a file, repair of damaged ones, and writing |
| `filters.js` `jpeg.js` `jpegwrite.js` `jbig2.js` `color.js` | Files with a password, packed streams, pictures and colors |
| `glyphs.js` `fonts.js` | The shapes of letters out of TrueType, CFF and Type 1 fonts |
| `content.js` `pictures.js` `draw.js` `looks.js` | Going through a page, and drawing it |
| `text.js` | The text of a page, its order, and what a screen reader reads |
| `engine.js` `worker.js` | The same in a worker, so that the page never waits for a drawing |
| `edit.js` `fields.js` `marks.js` `pages.js` | Steps that can be undone, fields, marks and pages |
| `blackout.js` `hidden.js` | Taking things out for good, hidden things, and making a file smaller |
| `merge.js` | How two versions become one |
| `take.js` `sample.js` | Pictures and text in and out, what Drive asks for, and a made-up file |
| `ui.js` `view.js` `tools.js` `panels.js` `pdf.js` | What you see |
| `page.js` | The page of its own |

A page loads `art.js` and `zip.js` and then these in the order of `web/pdf/index.html`, and `style.css` before `pdf.css`. Everything down to
`sample.js` also loads in Node. `worker.js` loads what it needs by itself and lies beside the others. Where no worker can be started, as in
a page that is opened from a folder, the same code runs in the page.


## Reading

The letters are drawn from the fonts in the file as shapes. They aren't given to the browser as fonts, because browsers refuse many of the
fonts that are in real files, and because a font from a stranger is better read by code that can only draw lines. For the fourteen fonts
that every reader is expected to have, and for fonts that aren't in the file, the browser's own fonts are used with the widths the file
gives.

It reads tables of objects of both kinds, objects in packs, files with several versions in them, Flate, LZW, RunLength, ASCII85, ASCIIHex,
fax, JBIG2 and JPEG, the usual color spaces with ICC taken for the nearest simple one, patterns, shadings, transparency, masks and layers.

It doesn't show JPEG 2000 pictures and forms that only exist as XFA, and it doesn't play sound, video and 3D. The page says so, and a button
opens the browser's own viewer with the same file. That button is always in the menu too.

A damaged file is searched for objects, and what can be found is shown, with a line that says it is damaged.


## Files with a password

The encryption of PDF files is old. RC4 and MD5 are broken, and AES as PDF uses it doesn't notice when a file was tampered with. They are in
the first block of `filters.js`, and only for opening files that others locked. Nothing in the suite is protected with them, no other part
of it may use them, and the program can't lock a file. The block gives out `Pdf.unlock` and `Pdf.plain`, which open files, and none of the
cryptography itself.

It opens files with RC4 from 40 to 128 bits, AES with 128 bits and AES with 256 bits, with crypt filters, with metadata that was left
readable, and with packs of objects. The password of the reader and the one of the owner both work. A file that has only an owner's password
opens without asking, and Drive previews and searches it like any other. Files that are encrypted for certain people with certificates
aren't opened, and the program says so.

You can try as often as you like. The password stays in memory while the file is open and is written nowhere. Drive shows a lock instead of a
preview, and search doesn't find what is inside.

The file is opened into memory, and Drive's copy stays as it is until you change something. Before the first change the program tells you
that the new version is saved without the password. In Drive it is encrypted like everything else, but anybody who gets a downloaded copy can
open it. The version with the password stays under History, and if you undo everything it is the newest one again. Pages, pictures and text
that you take out of such a file have no password either.

An author can ask that a file isn't printed, changed or copied from. Any program that can show the file could ignore that, so nothing is
blocked here. The program says what the author asked when you print, copy or change something, and in the details of the file.

If two computers changed a file with a password while it was closed, Drive keeps both versions, because merging needs the password.

The browser's `crypto.subtle` isn't used. It has no RC4 and no MD5, and it only answers later, while Drive's preview has to be there at once.


## Limits

A PDF can come from anybody. A stream may unpack to 512 MB, a picture may have 160 million dots, a file four million objects and fifty
thousand pages. Things may lie a hundred deep in each other, and references that go in circles end. Drawing a page stops after 30 seconds,
and it says that only a part is shown. Work in the worker can be stopped at any time.

Links go to `http`, `https` and `mailto` only. The address is shown first, and it opens when you say so. Scripts, actions, and files inside
of the file are never run or opened. If a field is worked out by a script, the program says that you have to fill it in yourself.

A PDF of 10 pages opens in about 530 ms, a letter in the search shows after about 10 ms, and the page then holds 6 MB. `PROGRAMS.md` says how that was measured.


## Writing

A change is written behind the file as it was, the way the PDF standard has it. So everything from before is still there byte for byte, and
the part that somebody signed too. If you undo everything, the file is exactly the one it was.

The whole file is written anew after blacking out, after hidden things were removed, after it was made smaller, and if it was damaged. Then
nothing is left in it that isn't used. If pages would be lost on the way, nothing is written.

Marks are ordinary annotations, each with its own drawing, so other programs show them the same way. Fields get their value and their
drawing. The program adds one entry of its own, `ALDL_Id`, to pages that were put in. Merging uses it to know them again.


## Blacking out

A black box alone hides nothing, as whoever gets the file can lift it. Here the page itself is written anew without the letters, lines and
parts of pictures beneath the box. A letter goes as a whole if the box touches it. Marks, links and fields beneath go too.

The new file is then read again. The program looks for letters beneath the boxes, and for the same words anywhere else, on other pages, in
notes, in the contents, in descriptions and in the details of the file. It tells you what it found, and can take those out too.

Three things it tells you and can't change. Earlier versions in Drive's History still have the words. The length of a box shows about how
long a word was. Words that are only a picture, such as in a scan, aren't found by searching, though a box over them takes the picture away
beneath it.


## Merging

Two versions are compared with the one they came from, object by object. Marks, answers in different fields, notes, and pages that were
turned, added or deleted go together. If one side deleted what the other changed, it stays. If both answered the same field differently, or
put the same pages into different orders, `merge` says no and Drive keeps both versions, so nothing is lost. It also says no for damaged
files. What one side blacked out or removed stays out, also if the other side went on from the version that still had it.

While a file is open, a version from another computer is taken in the same way. The steps from before can't be undone afterwards.


## Tests

`node web/pdf/tests/run.mjs` runs them all, two at a time. Those with a browser start a hidden one with a profile of its own.

With `CORPUS` naming a folder of PDF files, `write`, `edit`, `blackout`, `hidden`, `damage` and `jobs` use those too. `CASES` and `SEED` say
how many random cases are tried and which, for `damage`, `jobs`, `merge` and `lock`. `SHOTS` names a folder for pictures of the page.

`lock` compares the old cryptography with the published examples and with OpenSSL. It then opens files that libqpdf and Ghostscript locked, and
with `OFFICE=1` also LibreOffice. What isn't installed is left out, and the test says so.
