# Allodial Slides

The presentation program of Allodial Suite. It lives in `web/slides/` and does what [PROGRAMS.md](PROGRAMS.md) asks of a program. Open
`web/slides/index.html` in a browser to try it without Drive.

| File | What it does |
| --- | --- |
| `format.js` | the file, and its shape in memory |
| `themes.js` | themes, their layouts, and what an object looks like on a slide |
| `merge.js` | puts the edits of two versions into one |
| `edit.js` | every change that can be made, as plain functions |
| `forms.js` | the shapes, as outlines that are worked out for a size |
| `convert.js` | what Drive asks for without opening a file, Markdown, and a sample |
| `pptx-read.js`, `pptx-write.js` | PowerPoint files, in and out |
| `draw.js` | slides as elements, for the editor, the small pictures, presenting and paper |
| `write.js` | writing in a text or a table |
| `clip.js` | the clipboard |
| `desk.js` | an open deck, with undo, saving and what arrives from other computers |
| `stage.js` | the slide you work on, with selecting, moving, resizing and turning |
| `ui.js`, `side.js` | the bar, menus and find, then the list of slides, the notes and the panels |
| `show.js` | presenting, the notes for whoever speaks, and paper |
| `index.html`, `page.js`, `page.css` | the page of its own |

Everything up to `pptx-read.js` also runs in Node. Text and tables are those of Docs, so `format.js`, `merge.js`, `edit.js`, `math.js`,
`convert.js` and `paste.js` of `web/docs/` are loaded first, after `art.js` and `zip.js`. The order is the one in `index.html`.


## The file

An `.alslides` file is lines of JSON in UTF-8, then an empty line, then the bytes of the pictures one after the other. The first line is
about the whole deck. Every line after it is one slide, or a layout that came with an import.

```
{"alslides":1,"size":[960,540],"theme":{"name":"land"},"numbers":1,"seen":{"20261228x7k2m":3},"pics":[["p1","image/png",5120]]}
{"id":"a","layout":"title","objects":[{"id":"title","kind":"text","role":"title","text":[{"id":"t","text":["A garden"]}]}]}
{"id":"b","layout":"content","trans":"fade","objects":[{"id":"beds","kind":"shape","box":[88,132,500,74],"form":"roundRect","adj":[0.12],"fill":"a1","text":[{"id":"c","text":[["Beds",{"pt":18}]]}]}],
 "notes":[{"id":"n","text":["Ask who has a spade."]}],"steps":[{"id":"s","on":"beds","how":"fade"}]}
```

The slide `b` is one line in a real file.

- **size** is the width and height of a slide in points. All places and lengths are in points from the upper left corner.
- **theme** has a `name`, and what differs from that theme: `colours` and the typefaces `head` and `body`. `numbers` and `footer` are shown on every slide except
  those with `bare`.
- **missed** is a list of what an import had to leave out. It goes away when somebody has read it.
- **A slide** can have `layout`, `fill`, `back` (a picture), `skip`, `trans` (`fade`, `push`, `move`), `wait` in seconds before it goes on by
  itself, `objects` from the back to the front, `notes` and `steps`.
- **An object** has an `id`, which is given once and never changes, and a `kind` (`text`, `shape`, `line`, `pic`, `table`). `box` is left, top,
  width and height. With a `role`, such as `title` or `body`, it can go without a box and takes its place and its look from the layout.
- **More about objects**: `turn` in degrees, `flip`, `group` (the ids of its groups, the outermost first), `name`, `alt`, `link`, `lock`, `fill`, `clear`, `stroke`,
  `thick`, `dash`, `shade`, `see` (how solid it is), `across`, `pad`, and `fit` (`grow`, `shrink` or `none`).
- **A shape** has a `form` and `adj`, its own numbers, both named as in PowerPoint, or a `path` in a box of 1000 by 1000. **A line** has `start` and `end`,
  can `bend`, and is tied to objects with `tie0` and `tie1`. **A picture** has `pic` and `crop`.
- **Text** is a list of paragraphs, and **tables** are written, as in [Docs](DOCS.md). A look has some more settings here, `pt` for the size, `ink` for the colour,
  `face` for the typeface, and `bold` and `slant`, which can be 0 where the layout has them.
- **A colour** is `#rrggbb` or a name from the theme: `bg`, `ink`, `soft`, `dim`, and `a1` to `a6`. `a1~40` is a part of it mixed into the background. A `fill`
  can also be an angle with two or three colours.
- **A step** says which object (`on`) appears `how` (`appear`, `fade`, `move`), `from` which side, `by` paragraph or as a whole, whether it goes `out`
  instead, and if it starts `with` or `after` the one before and not on a click.
- **seen** says which edits this version has in it, as in Docs.

The same deck always gives the same bytes. Nothing in a file is trusted. What isn't allowed is left out when it is read, links are only http, https, mailto or `#` and
the id of a slide, and there are limits for how many slides, objects and paragraphs there can be and how deep they are nested. Settings and kinds of
objects that this version doesn't know stay in the file and aren't shown. A file with a higher version is not opened, and neither is one that is cut off. An empty
file is a deck with one empty title slide.


## Merging

`merge(base, one, other)` goes slide by slide, object by object and setting by setting, and gives the same bytes whichever side comes first.

- One can move a box while another one colours it and a third one writes in it.
- Letters that both typed in one text all stay, also in the same place. This is the merging of Docs.
- A slide or an object that one side deleted stays if the other side changed it.
- Slides that were moved, put in or duplicated keep their order as far as both agree.
- If both changed the same setting of the same object, such as its place, one of the two is taken, on every computer the same.
- `seen` works as in Docs, so somebody who already has an edit doesn't merge it again.

What another computer saves is shown at once, except while you drag something or put together a letter from several keys. Undo takes back only
your own edits.


## Themes

There are six, Plain, Margin, Poster, Night, Land and Cards. Each draws a title, a section, a title with text, two columns, a picture with text and an empty slide by itself, with a few sets of
colours to choose from. Objects with a role and colours from the theme change with it, and what you placed or coloured yourself stays.


## Presenting

| | |
| --- | --- |
| Start | Ctrl+F5 from this slide, F5 from the first one |
| Next | →, ↓, space, Enter, Page Down, a click, a swipe to the left |
| Back | ←, ↑, Backspace, Page Up, a swipe to the right |
| A certain slide | its number, then Enter |
| Black, white | B, W |
| Pointer | L |
| Notes for you | S |
| End | Esc |

The notes open in a window of their own, with the slide, the next one, a clock and a timer. Where a program can't open a second window, as in the desktop app,
they are next to the slide in the same window. A transition of the kind `move` lets things that are on both slides glide to their new place. With reduced motion set, nothing moves.

Printing puts one slide on each page, in the size of the slides, or a slide with its notes on A4. "Save as PDF" is one of the browser's printers.


## PowerPoint

These come along in both directions: text with its look and lists, shapes, freely drawn outlines, lines that are tied to shapes, groups, pictures with their crop, tables, the colours and typefaces of the theme,
layouts, notes, links, slide numbers and footers, skipped slides, transitions, and steps that appear, fade or move.

When a file is opened, the layouts of its template become layouts of the deck.

What can't be brought along is listed above the slide after an import, and shown after a download. The main ones are

- charts, whose numbers become a table
- diagrams, which become single shapes
- films and sound, of which the picture stays
- equations, which become plain text
- transitions and effects of other kinds, which fade
- comments, macros, handwriting, glow and reflections
- text in columns or running upwards, patterns, and round colour gradients


## Tests

`node web/slides/tests/run.mjs` runs all of them, two at a time, or only those you name.

| Test | What it tries |
| --- | --- |
| `format.mjs` | reading, writing, limits, damaged files and files of a later version |
| `together.mjs` | some thousand merges of random edits, both ways round, and two to four people at once |
| `office.mjs` | PowerPoint there and back, alone and through LibreOffice, and damaged and hostile files |
| `stage.mjs` `text.mjs` `deck.mjs` | working with the mouse and the keyboard in a browser |
| `save.mjs` | saving, and what arrives from elsewhere while you type or drag |
| `show.mjs` | presenting, the window with the notes, and paper |
| `phone.mjs` | a narrow window and a finger |
| `webkit.py` | the same page in WebKitGTK, which the desktop app uses |

`SHOTS=folder` keeps pictures of the page. They need a browser of the Chrome family, LibreOffice for `office.mjs`, and `xvfb-run` for `webkit.py`.
