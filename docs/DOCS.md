# Allodial Docs

The document editor of Allodial Suite. It lives in `web/docs/` and does what [PROGRAMS.md](PROGRAMS.md) asks of a program. Open
`web/docs/index.html` in a browser to try it without Drive.

| File | What it does |
| --- | --- |
| `format.js` | the file, and its shape in memory |
| `merge.js` | puts the edits of two versions into one |
| `edit.js` | every change that can be made, as plain functions |
| `convert.js` | Markdown, HTML and plain text |
| `docx.js` | Word files, in and out |
| `paste.js` | what other programs put on the clipboard |
| `review.js` | what is different between two versions, and suggested edits |
| `math.js` | equations, from the text you type to a drawing |
| `draw.js`, `layout.js` | paragraphs as elements, and which of them stand on which page |
| `editor.js`, `ui.js` | the text you write in, and what is around it |
| `tools.js` | what stands next to a selection, a table or a picture |
| `palette.js` | all commands in one list, and templates |
| `cards.js` | notes that are pinned beside the text, and drawing on them |
| `writing.js` | the writing mode |
| `index.html`, `page.js`, `page.css` | the page of its own |

Everything up to `docx.js` also runs in Node. The files are loaded in the order in which `index.html` has them.


## The file

An `.aldoc` file is lines of JSON in UTF-8, then an empty line, then the bytes of the pictures one after the other. The first
line is about the whole document. Every line after it is one paragraph, table, page break, footnote, comment, suggestion or note beside the text.

```
{"aldoc":2,"page":{"size":"a4","margins":[25,25,25,25]},"footer":["","{page}",""],"seen":{"20261228x7k2m":3},"pics":[["p1","image/png",5120]]}
{"id":"a","style":"h1","text":["A garden"]}
{"id":"b","text":["The courtyard has been ",["gravel",{"b":1}]," for years",{"note":"n1"},"."]}
{"id":"c","list":"check","done":1,"text":["Ask the owner"]}
{"id":"d","kind":"table","cols":[["c1",100],["c2",200]],"rows":[{"id":"r1","cells":[[{"id":"e"}],[{"id":"f"}]]}]}
{"id":"g","kind":"break"}
{"note":"n1","text":[{"id":"h","text":["Since 1990."]}]}
{"comment":"k1","by":"Mara","at":1766900000000,"text":"Is it?","quote":"gravel","replies":[]}
```

- **page** has `size` (`a4` or `letter`), `wide` if it lies on its side, and `margins` in millimetres: top, right, bottom, left. `columns` can be 2 or 3.
  `header` and `footer` have a left, a middle and a right text, where `{page}` and `{pages}` stand for the numbers. `first` leaves both out
  on the first page.
- **id** is given once and never changes. Ids are up to 64 letters, digits, dots, dashes and tildes.
- **A paragraph** can have `style` (`title`, `subtitle`, `h1` to `h4`, `quote`, `code`, `caption`), `list` (`bullet`, `number`, `check`) with `level`
  1 to 8 for nested ones, `start` for the first number and `done` for a ticked item, `align` (`center`, `right`, `justify`) and `line`, the space between lines.
- **text** is a row of parts. A part is a string, or a string with its look, or a picture `{"pic","w","h","alt"}`, or a footnote `{"note"}`, or an equation `{"eq"}` as it was typed. An object can have its look in `look`.
  A picture can have a `side` (`left`, `right`) where the text goes around it, and `crop`, the parts that are cut off at the top, right, bottom and left.
- **A look** has `b`, `i`, `u`, `s`, `code`, `up` (`super` or `sub`), `size` in points, `color` and `mark` as `#rrggbb`, `link` (http, https and
  mailto, or `#` and the id of a paragraph), `font` (`serif` or `mono`), `comments` (the ids of those about it), and `added` or `removed` (the id of a suggested edit).
- **A table** has columns with an id and a width, where only the proportions of the widths matter, and rows with an id. A cell is a list of paragraphs.
  It can have a color, `fill`, and a place in its height, `across`. If it belongs to a larger cell, `of` names the row and the column where that one begins.
- **Suggested edits** are marked where they are, with `added`, `removed` or `changed` and the id of the suggestion. What changed only in its look has the old one in `was`.
- **Other blocks** are a page break, a line across and a table of contents, with `kind` set to `break`, `rule` or `toc`.
- **A note beside the text** is a line `{"card":"<id>","at":"<id of a paragraph>","x":24,"y":0,"text":"Check the tide"}`. `x` counts from the left edge of the text, or from the
  right one if `edge` is `end`, and `y` from the top of the paragraph. `w` and `h` are its size, `color` is `yellow`, `green`, `blue`, `pink` or `grey`, `fold` is 1 if it is folded and `clear` if
  you can see through it. `strokes` is what was drawn on it, each line as `"red 7 96 160 12 4"`, the ink, the width, where it starts and the steps from there, in quarters of a pixel.
- **pics** in the first line gives the id, the type and the length of each picture. PNG, JPEG, GIF and WebP are taken.
- **seen** says which edits this version has in it. See below.

The same document always gives the same bytes. What isn't allowed is left out when a file is read. A document that has nothing new in it
says 1 in its first line and opens in older copies of Docs too. Otherwise it says 2, which those refuse to open. From 2 on, what a program doesn't know stays in the file, and it isn't
shown. A file that is cut off isn't opened and says why. An empty file is an empty document.


## Merging

`merge(base, one, other)` takes a document as one long row of letters, with a mark in front of every paragraph. Both versions are laid
against the one they were made from. Then these hold.

- Letters are never lost. If one side deletes a paragraph and the other types in it, what was typed stays.
- If both type at the same place, both texts are there, one after the other, and neither is cut into by the other.
- A paragraph that one side splits, joins or moves keeps the edits of the other side.
- Bold, colors and links are merged for each letter, styles for each paragraph, and tables by row, column and cell.
- A note beside the text keeps what both wrote and drew on it. If its paragraph is gone, it moves to the one before. If one side deletes a note while the other writes in it, it stays.
- If both change the same setting, for example the color of the same word, the one with the lower bytes wins, so every computer decides alike.

Two things can surprise you. Letters that are the same can't be told apart, so an edit next to a deleted copy of the same letter can end up
beside it. And of words that were on both sides of a big rearrangement, a few can be there twice. The tests count both.

While a document is open, `changed` needs to know what the other version was made from. For that, each opening of the file has a random name in
`seen`, with the number of times that it saved something new. If several people write at once, `merging.meet` finds the newest version that both know,
and everybody ends with the same text. The name starts with the day, so the file shows on which days it was written in, and how often it was saved,
but not by whom. Only the newest 200 names are kept.


## Pages

`layout.js` measures each paragraph once, with the browser itself, and then puts lines on pages. Only the pages near the window are in the page of the
browser. When you type, only that paragraph is measured again, and counting stops at the first page that starts with the same line as before.
Printing draws all pages, each exactly one sheet, so paper and PDF have the breaks that you see. Below 700 pixels there are no pages, and the text is as wide as the window.


## The writing mode

Ctrl+Shift+F, or the button at the right of the bar, leaves nothing but the text in one column. Escape goes back to the same place and the same selection. It asks the browser
for the full screen. If the browser refuses, it fills the window. The keys for formatting, finding and the list of all commands go on working.

- The text is laid out a second time, as one column with a layout of its own. The pages stay as they were, so going back takes no counting, and printing gives the same pages from both.
- Move the mouse, and three buttons appear for a new note, for how it looks, and to leave. They go when you type.
- Size, length of lines, typeface, colors, what is dimmed, the line in the middle and the number of words are kept on this computer, never in the document. All but the first
  four are off until you turn them on. The line stays in the middle only while you type, so a click never moves the text.
- `editor.marks` says whether anything may be marked in the text. It is false in the writing mode. The browser's spelling asks it, and so should everything else that ever marks words, such as grammar.


## The bar and the sign of bitcoin

The bar has what you need most, then what can be put in. On a wide screen all of that is one click away, with its name if there is a lot of room. On a narrow one
what doesn't fit is behind the plus. Everything is also in the menus above the bar and behind Ctrl+/.

If you type `$$`, it becomes ₿. Press Backspace right after and you have the two dollars back, and they stay. That is also how you begin an equation in the text, or you use
Ctrl+Alt+E. It works the same in the other programs and in ordinary fields. You can turn it off under Edit, or in your profile, for the browser you are in.


## Notes beside the text

Ctrl+Alt+N pins a note at the paragraph with the cursor. You can write in it, draw on it, drag it anywhere, and hide all of them with Ctrl+Alt+H. In the writing mode you see the
whole note if there is room beside the text. Outside of it, and on a phone, it is a small square at the edge of the text that opens it.

A comment is something else. It is about certain words, somebody answers it, it gets settled, and it goes to Word. A note is a reminder at a place, for whoever writes. Notes are never printed and
never exported, unless you choose “Only the notes beside the text” under Download as. But they are in the file, so everybody who can open the document can read them.

There is no drawing straight over the text, because the text would move away under it. Draw on a large note that you can see through instead.


## What a Word file loses

`Docs.imports.docx(bytes, name, { left })` fills the array `left` with what the file had and the document hasn't, or shows in another way, such as “2 charts” or “landscape pages”. The most important
comes first, and there are never more than twelve. It stays empty if nothing is different.

- Typefaces that Word and other programs take by themselves, such as Calibri, Arial and Times New Roman, aren't named, though they are shown as others too. Otherwise nearly every file would have a list.
- Numbers of headings become text, such as “2.1 Costs”. They are right when the file is opened, but they don't count on by themselves.
- A document has one kind of page. If a file has several, it gets the page, the header and the footer of the part with the most text in it.


## Tests

In `web/docs/tests/`, each run with plain `node`. Those that need a browser start a headless one of their own.

| Test | What it checks |
| --- | --- |
| `newer.mjs` | what the second version of the file added, and files from other versions |
| `word.mjs`, `more.mjs` | the same in Word files, and in the browser |
| `left.mjs` | what is said about a Word file that has more than Docs does |
| `cards.mjs` | notes beside the text in the file, in merges and in older copies |
| `writing.mjs` | the writing mode and the notes, in the browser |
| `merge.mjs`, `edit.mjs` | many random edits on both sides, and every change by itself |
| `together.mjs` | two to four people who write at once |
| `convert.mjs` | Word, Markdown, HTML and text, in and out, and hostile files |
| `office.mjs` | Word files, by converting them with LibreOffice if it is there |
| `editor.mjs`, `paste.mjs`, `ui.mjs` | writing, pasting, and everything around the text |
| `pages.mjs` | that pages are drawn and printed as they were counted |
| `speed.mjs` | how fast a document of 300 pages is, also in the writing mode |


## What is missing

- There are three typefaces, one plain, one with serifs and one like a typewriter. A Word file with others keeps its text and sizes, but its pages break elsewhere.
- No sections with their own page size, no tables inside of tables, and no drawings except on notes beside the text.
- Headings have no numbers that count by themselves.
- Notes beside the text aren't found by the search, and they don't count as words.
- You don't see the cursors of others.
- If two people work on the same sentence at once, a word can now and then be there twice. That was so in 11 of 6,642 random merges.
- If a suggestion divides a paragraph around a table, Word doesn't get it as a suggestion.
- Selecting by dragging doesn't work if you begin under the small bar that stands at a selection.
- In a document of 300 pages, a letter can take up to two pictures to show on a busy computer.
- Text boxes from Word come after the paragraph they were next to.
- It was never opened in Word itself, on a real phone, or with a screen reader.

A document of 36 paragraphs opens in about 240 ms, a letter shows after about 2 ms, and the page then holds 7 MB. `PROGRAMS.md` says how that was measured.
