# Allodial Forms

A program for forms and surveys. Its files end in `.alform`. It is the program for those files in Drive, as
[PROGRAMS.md](PROGRAMS.md) describes, and it also has a page of its own, `web/forms/index.html`, which works when you open it as a file.

Drive can't share a file with other people yet, so there is no link that somebody else could open. There are two ways to get answers:

- You let people fill in the form on your computer, one after another.
- You save the form as a page and send it. It gives people a file with their answers, and you drop that file into the form.


## The parts

| File | What is in it |
| --- | --- |
| `base.js` | What a form and an answer are, which part comes next, what is said about an answer that doesn't fit, and points |
| `fill.js` | How a form looks to whoever fills it in |
| `sent.js` | What only the page that is sent does |
| `file.js` `merge.js` | The file, and how two versions of it are merged |
| `edit.js` | Every change to a form, and how answers come in |
| `sums.js` | What the answers come to, the table, and CSV and Sheets |
| `out.js` `samples.js` | The page to send, and the forms to start from |
| `ui.js` `builder.js` `results.js` `forms.js` | What you see |
| `page.js` | The page of its own |

Everything down to `samples.js` also loads in Node. A page loads `art.js` and then these in the order of the table, and `style.css`
before `forms.css`. `base.js`, `fill.js` and `sent.js` are each one function, because their text is written into the page that is sent.
They must not use anything from outside of it.


## The file

A file is JSON in UTF-8. The same content is always the same bytes. Names are sorted, and only what differs from an empty form is
written down. Each question, each picture and each answer has a line of its own.

```json
{"allodial":"forms","version":1,"id":"k3m9x2p7qa",
"form":{"title":"Garden day"},
"items":{
"b7…":{"kind":"choice","need":1,"options":{"c1…":{"order":"V","text":"Yes"},"c2…":{"go":"end","order":"W","text":"No"}},"order":"V","title":"Can you come?"}},
"answers":{
"x9…":{"at":1800000000000,"in":{"b7…":["c1…"]}}},
"gone":["w4…"],
"seen":{"20270320x7k2m":4}}
```

`form` has what belongs to the whole form.

| Name | What it is |
| --- | --- |
| `title` `about` `pic` `alt` | Title, description, picture, and what is in the picture |
| `next` | Where the first part goes on, if not with the next one |
| `thanks` `back` `shut` | What it says at the end, how an answer file gets back to you, and what it says when it takes no answers |
| `closed` | It takes no answers |
| `quiz` `show` | It gives points, and shows them at the end |

`items` has the questions, the texts and the headings of parts by their names. They come in the order of `order`, which is a text
between those of its neighbours, so that moving one changes only that one.

| Name | What it is |
| --- | --- |
| `kind` | `short` `long` `email` `number` `choice` `choices` `dropdown` `scale` `rating` `grid` `date` `time`, or `text` for a text without a question, or `section` where a part begins |
| `title` `about` `pic` `alt` | As above |
| `need` | It needs an answer |
| `options` | Each has `order`, `text`, and `go` for the part that follows if it is chosen |
| `other` `mix` | There is a line for other answers, and the order is another one for everybody |
| `rows` `cols` `many` `once` | A grid, with several in a row, or each column only once |
| `from` `to` `low` `high` `stars` | The ends of a scale and what they mean, and how many stars |
| `check` `whole` | What an answer has to be. `check` has `how`, and `min`, `max` or `text`, and `say` if you say it yourself |
| `next` | In a section, where to go after it. It is the name of another section, or `end` |
| `points` `right` `why` | For a quiz |
| `gone` | It was taken out, but there are answers to it |

An answer has `at`, the time in milliseconds since 1970, and `in`, the answers by question. How an answer looks depends on the family
of its question and not on the question itself, so a short text can become a long one and keep its answers.

| Question | Answer |
| --- | --- |
| Text and email address | A text |
| Number, scale and stars | A number |
| One choice, several choices, dropdown | A list of names of options, and `{"other":"text"}` for an answer in somebody's own words |
| Grid | For each row a list of names of columns |
| Date and time | `2027-04-17` and `09:30` |

`how` is `file` if an answer came in a file. `left` has what didn't fit the form when it came in, as question and answer in words.

`pictures` has each picture as its type and its data in Base64. `gone` has the names of deleted answers, so that they stay deleted.
`kept` has texts that lost against another one when two versions were merged. `seen` counts what each window has saved, and that is how
two versions can tell which of them knows about the other.

A file of version 1 can have names and kinds in it that this program doesn't know. They stay in the file. A file with a higher version
isn't opened, and the program never writes over a file that it couldn't open.


## Files with answers

A file with answers ends in `.alanswer` and holds the answers of one person.

```json
{"allodial":"form answers","version":1,"form":"k3m9x2p7qa","id":"x9…","title":"Garden day","at":1800000000000,
 "in":{"b7…":["c1…"]},
 "asked":{"b7…":{"kind":"choice","title":"Can you come?","options":{"c1…":"Yes"}}}}
```

**These files are not encrypted and not signed.** Whoever gets one on the way can read it. Whoever changes one can't be found out, and
somebody who has the file of another person can make a newer one that takes its place. The page says that the file isn't encrypted, and
so does Forms when you save the page.

There is nothing in it about the person or their computer apart from what they wrote, the time, and a random name for this answer.
`asked` has the questions in words as they were. It is only used to say what an answer meant if the form has changed since then.

When a file comes in, this is what happens to it.

- The same file twice counts once.
- If somebody changed their answers and saved again, the newer one takes the place of the older one. The order in which they come in
  doesn't matter.
- An answer that you have deleted doesn't come back by itself. You are asked.
- A file for another form isn't taken in. A copy of a form is the same form in this respect.
- If the form has changed, everything that still fits is taken in. The rest is kept with the answer, and you are told what it is and why.
- If the form takes no answers any more, you are asked first.

The file can come from anybody, so it is read like something hostile: only known shapes, limits on number and length, and its text is
only ever shown as text. A file may have 4 MB.

A form takes in 100,000 answers, and then it says that it is full. It still opens with up to four times as many, because two computers can
each add some before they meet.

An answer that comes over a real link one day can be the same file. Nothing in the form or its answers would have to change for that.


## The page to send

It is one HTML file with the form, the three parts from above and their style in it. Its Content Security Policy allows only this one
script and this one style, by their hashes, and pictures that are in the file. It allows no connection to anything. Links that you write
into a text can be clicked, and then the browser opens them.

What isn't in it: answers, deleted answers, questions that were taken out, and texts kept from merging. The right answers of a quiz are
only in it if the points are shown at the end. Then somebody who reads the source of the page can find them.

It is meant for a computer. iPhones are reported to show such a file only as a preview, in which nothing can be filled in, and on Android it
hasn't been tried yet.

The page knows nothing of what you change later. If you stop taking answers, those who have it can still fill it in.


## Filling it in on this computer

The form takes the whole screen, and after each person it starts again. If somebody leaves in the middle, it asks after three minutes and
then clears what was written. An answer is saved at once, and undo doesn't take it away.

This is not a lock. Somebody who wants to can leave it and look at everything that is open on the computer.


## Merging

It goes question by question and answer by answer, and gives the same whichever side comes first.

- Answers from both sides are all there. A deleted one stays deleted, also if the other side doesn't know that yet.
- Of one question each property counts for itself. If one side changed the title and the other an option, both changes are in it.
- If both changed the same text, one of them shows and the other is kept. You find it in the settings, under "Left over from two
  computers".
- If one side deleted a question and the other changed it, it stays.
- A question that was taken out stays in the file for as long as there are answers to it.

Undo uses the same rules, so it takes back your own changes and leaves those of others.


## Results

The bars of a choice show the share of those who answered that question, and the whole width stands for all of them. Where people could
choose several, the shares can add up to more than 100%. The columns of a scale stand on zero and include the numbers that nobody chose.
Somebody who didn't get to see a question counts as one who didn't answer it.

In a CSV file, a text that a spreadsheet would take for a formula gets a `'` in front of it. If Sheets is loaded too, the table can also be
saved as `.alsheet`.


## Limits

A form can have 5000 questions, 2000 options in a question, 500 rows and 100 columns in a grid, and 100000 answers. Pictures are made at
most 1600 pixels wide or high. They are drawn anew, so the place and the camera aren't in them any more.

A form with 60 answers opens in about 90 ms, a letter shows after about 1 ms, and the page then holds 6 MB. `PROGRAMS.md` says how that was measured.


## What is missing

- A link that somebody else can open, and answers that come in by themselves
- Encrypted answers
- Files as an answer
- Pictures for options
- Reading forms of other programs
- Forms in other languages. What the program itself says to people who fill in a form is in English


## Tests

`node web/forms/tests/run.mjs` runs all of them, two at a time.

| Test | What it tries |
| --- | --- |
| `merge.mjs` | Random edits on two sides, and in two open windows. The number of cases can be given |
| `format.mjs` | Files there and back, damaged and hostile files, and what is in the page to send |
| `answers.mjs` | What is said about answers, ways through a form, points, counts, CSV and Sheets |
| `build.mjs` `fill.mjs` `results.mjs` | A browser without a window, with real keys and a real mouse |
| `sent.mjs` | The page is saved, opened from the disk and filled in, and its files are dropped into the form |
| `shared.mjs` | What another computer saves while somebody types, and saving that fails |
| `drive.mjs` | Forms in a window of Drive, with made-up files |

With `SHOTS=folder` the tests in a browser leave pictures there.
