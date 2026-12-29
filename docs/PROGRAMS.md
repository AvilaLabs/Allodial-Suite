# How a program fits into the suite

Drive keeps files and knows nothing about what is inside of them. A program such as Docs, Sheets, Slides, Forms, Notes, Photos, Calendar or Contacts is an editor for one kind of file.
PDF is one too, but its files stay ordinary PDFs that any other program opens.
Mail is the exception. It has several files that belong together, so Drive opens it as a whole, with `whole` in `programs.js`.
It gets the bytes of a file, shows them, and gives bytes back. It never sees a key, the host, or where the file is kept.


## What a program gives

Each program is a folder in `web/` with plain scripts and one global object.

```js
const Docs = {
  ending: 'aldoc',               // how its files end
  blank(),                       // the bytes of a new, empty file
  open(element, file, options),  // shows it, and gives { changed(bytes), save(), unsaved, bytes(), close() }
  merge(base, one, other),       // bytes with the edits of both
  preview(bytes),                // { title, paras } or { rows } for the small picture in Drive
  text(bytes),                   // all of its words, for searching
  imports: { docx: async (bytes, name, { left }) => bytes },
  exports: { docx: async (bytes, name) => Blob },
};
```

`starts` is optional too. It is a list of `{ name, what, make }`, where `make()` gives the bytes of a file that isn't empty, such as a letter or a budget. Drive shows them
as "Start something new" on the page of the program, which you reach by the sign at the left of an open file.

An import adds to the array `left` what the file had that isn't in the result or looks different, in a few words each, such as "2 films". Drive then shows
that list. At most 12, the most important first, and nothing if everything came along.

`blank`, `merge`, `preview`, `text` and the imports and exports don't touch the page, so they can be tested without a browser.


## When a program is loaded

Drive starts without its programs. `parts.js` has the scripts of each in their order, and `loaded(kind)` in `programs.js` gives the program as soon as they are
there. What Drive needs before that, such as the ending of its files, is in the table of `programs.js`. A program that uses another one lists it there, under
`needs` if it can't open without it and under `with` if only some of its commands use it.

In the desktop app and on a phone, a program is loaded when you open it or when Drive draws the small picture of one of its files. In a browser that would tell the host which program
you use. So a browser asks for the parts of all of them when the page begins, eight at a time and always in the order of `parts.js`. What you open runs as soon as
its parts are there, and the others run one after the other when the page has nothing else to do. The host sees only the first of these.
The address of each part carries the version of the page, and a host with another version gives nothing. A page never mixes parts of two versions
that way, and it says that it has to be loaded again.


## What a program gets

`file` is one open file.

```js
file.name                  // without the ending
file.readonly              // true for an old version
await file.read()          // the newest bytes
await file.save(bytes)     // returns once they are written down on this computer. One at a time, and made when it is their turn
await file.rename(name)
file.pause                 // milliseconds to wait before saving, as each save is stored whole
```

If another computer saves the same file while it is open, the program is told with `changed(bytes)`. It merges those with what is on the screen,
keeps the cursor where it was, and saves the result.

`save()` writes down at once what isn't yet, and `unsaved` says if there is something. Drive asks for both when the window goes away. `close()`
saves too, and fails if that isn't possible, so the file stays on the screen. `options.name` is what comments are signed with.
`options.add(bytes, name)` puts a new file beside this one and returns once it is stored, and the ending of the name says which program it belongs to. It isn't there for an old version.

Photos shows files of Drive that aren't its own. A program that needs this has a function `drive(file, { readonly })`, and what it gives is
`options.drive`. If `open` gives a `look()`, Drive calls it when any file has changed.


On a phone the back button first closes what is open inside of a program. If `open` gives a `back()`, Drive calls it, and it says with true that it closed
something. Without one the program gets the key Escape, as on a computer.

`Hand` in web/typing.js knows a phone in somebody's hand. `Hand.on` is true there, and not on a tablet or on a laptop with a touch screen, and `<html>` has the
class `hand`. `Hand.sheet(e, shut)` shows a menu or a small window at the lower edge of the screen, and calls `shut` when it is pulled down.

`bytes()` gives the file as it is on the screen without saving it, or null. While something isn't saved yet, Drive asks for it every few seconds and keeps it as a
draft on this computer, encrypted. After a crash Drive makes a version out of the draft, as if the program had saved it. So the bytes have to be as good
as saved ones, and if `merge` goes by numbers of what everybody has seen, by a number that a save didn't have.


If `open` gives `menus()`, Drive draws a row such as File, Edit and View above the file. It returns `[name, lines]` for each menu, and a line is
`[text, what happens, if it is on, null, { keys, off }]` or `'-'` for a line across. Drive asks for them each time one is opened, so they always fit what is selected.
Drive begins the menu File itself, with a new file, renaming, copying, moving, the history and deleting, and what the program has for File goes in the middle.
`ready` is a promise that is done when the file is on the screen.


## Merging

Two computers can change one file without hearing of each other. Drive then has both versions and the one they were made from, and calls
`merge`. Each computer may do this on its own, so these have to hold.

- `merge(base, one, other)` and `merge(base, other, one)` give the same bytes, on every computer.
- `merge(base, one, base)` and `merge(base, one, one)` give `one`.
- If both people have the file open, each has taken in part of what the other wrote, and the version Drive takes for the common one may be older than
  that. A program that has this problem can add `merge.wants(base, one, other)`. If that is true, `merge` gets a fourth argument, a list of versions
  from before, the oldest first. Docs counts the edits of each window in the file, and looks for the newest version that both sides contain.
- What only one side did is in the result. If both changed the same thing, nothing that somebody typed is lost.


## QR codes and the camera

`Scan` writes QR codes and reads them, for every program. It is the only place in the suite that does. Nothing from outside is in it.

```js
Scan.write(bytes, { level: 'M', label: 'What a screen reader says' })  // an <svg>, or null if it is too much for one code. Text works too

const view = Scan.camera({
  onread(bytes) { … },          // a code was read, and it isn't the same as the one before it
  onfail(words, kind) { … },    // there is no picture. Show the words. `kind` is 'none', 'busy', 'refused', 'unable' or 'lost'
});
dialog.append(view);            // the camera starts when it can be seen
view.stop();                    // off for good. Make a new one to begin again

Scan.read(gray, width, height)  // the bytes of a code in a picture with one byte for a point, or null
```

`view` is an element of at most 340 pixels, or as wide as its place. The camera is on only while the element is in the page and can be seen. If you take it out, close the dialog it
is in, or hide the window, the camera is off in that moment. It comes back when the window does, but not after `stop()`. A yes that comes after the element is gone turns
nothing on.

A phone begins with the camera at its back, and a laptop with the one in front, which shows you as a mirror does. If there are several there is a
button to switch. The sound is never asked for.

What `onread` gives comes from a stranger until you have checked it. A code can hold anything, and anybody can hold one in front of a camera.

The pictures go to `scan-reader.js`, a worker that can't connect to anything, one at a time, and nothing keeps them. If the worker doesn't start, the page reads by itself, four times a second.

Versions 1 to 25 are read, with all levels and masks, dark on light and light on dark, mirrored too, and with bytes, numbers and capital letters in them. The writer makes versions 1 to 40.
A code on a screen is read best with a cell of at least 3 points in the picture of the camera, so a code for a webcam shouldn't be larger than about version 15, which holds 412 bytes at level M.
Kanji aren't read. Of a text that was split into several codes, each code is given by itself.

A page of its own loads `art.js`, `scan.js` and `scan-camera.js`, and `scan.css` after `style.css`. A page that only writes codes needs `scan.js` alone.

In a browser the camera needs https or this computer's own address, and the person is asked. The desktop app says yes for its own page, and only to the picture of a camera.

`node web/tests/scan.mjs` prints how many codes are read from a simulated camera with each kind of damage, and how long a picture takes. `web/tests/camera.mjs` tries the camera in a browser
that films a file.


## Rules

- A program can't connect to anything. The page forbids it, and everything it needs is in this repository.
- What is in a file is never trusted. It can't become script or markup in the page, and a damaged file gives a message and not a crash.
- The format is documented, and a newer version of a program can read what an older one wrote.
- All programs are in one page, so a style, an animation or a function at the top of a script has a name that no other program uses. Docs has `docs-`, Sheets `als-`,
  PDF `alpdf-`, and so on. `node web/tests/names.mjs` fails if a name is there twice.
- It looks like the rest and uses the same style sheet, in light and in dark.
