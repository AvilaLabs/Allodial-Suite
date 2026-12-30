# Allodial Contacts

An address book whose files end in `.alcontacts`. One file is one book with everybody in it, and you can have several. It is the program
for those files in Drive, as [PROGRAMS.md](PROGRAMS.md) describes, and it also has a page of its own, `web/contacts/index.html`, which
works when you open it as a file.

Phone numbers, email addresses and websites are links that only do something when you click them. Nothing is ever looked up on the net,
and that includes pictures.


## The parts

| File | What is in it |
| --- | --- |
| `format.js` | The file, a person in memory, and how names, addresses and dates are put together |
| `merge.js` | How two versions become one |
| `book.js` | An open book, with undo, saving, and taking in what another computer wrote |
| `find.js` `same.js` | Searching, order and numbers, and people who are in the book twice |
| `vcard.js` `csv.js` `signature.js` | Files of other programs, and people found in a text that was pasted |
| `given.js` | What Drive and other programs ask for without opening a book |
| `ui.js` `list.js` `person.js` `panels.js` `contacts.js` | What you see |
| `sample.js` `page.js` `page.css` | A made-up book, and the page of its own |

Everything down to `given.js` also loads in Node. A page loads `art.js`, `scan.js`, which draws the QR code, and then these in the order of the table, and `style.css` before
`contacts.css`.


## The file

The first line says what it is. Then there is one line of JSON for each person, sorted by id, an empty line, and the pictures as plain
bytes, one after the other. The text is UTF-8. The same content is always the same bytes, and only what is there is written down.

```
{"alcontacts":1,"sort":"last","labels":[["k3m9x2ab","Choir"]],"apart":[["id","id"]],"seen":{"kd0abc":3}}
{"id":"8fk2…","name":{"first":"Ana","last":"Ruiz"},"tel":[["p7d2m4xs","mobile","+34 600 123 456"]],"labels":["k3m9x2ab"],"star":1,"pics":[["image/jpeg",5120,2839471]]}

(5120 bytes of the picture)
```

**The first line** has the version, `sort` if it isn't by first name, the `labels` with id and name, `apart` for pairs of people who
somebody said are not the same, and `seen` for merging. `came` has what is to be said about an import when the book is opened for the
first time.

**A person** has

- `name` with `prefix`, `first`, `middle`, `last`, `suffix`, `nick`, `firstSound`, `middleSound`, `lastSound` and `as`, which is shown in
  place of the rest. `order` is `last` if the family name comes first. Without it the letters decide, so 山田太郎 is right by itself.
  Somebody with one name only has `first`
- `tel`, `mail`, `addr`, `web`, `chat`, `date`, `rel`, `work` and `own`, which are lists of `[id, label, value]`. A label is any word. For
  `chat` it is the service, and for `own` the name of the field. An address has `street`, `more`, `box`, `city`, `region`, `code`,
  `country` and `cc`, and work has `company`, `department`, `title` and `sound`
- `labels`, `star`, `note`, and `pics` with type, length and checksum of each picture
- `also`, for parts of the name that somebody else wrote at the same time
- `vcard`, lines of a vCard that Contacts doesn't know. They are written out again
- `gone`, the time when the person was deleted, and `into`, the person they were joined with

A date is `1990-05-03`, or `--05-03` without a year, `1990-05` or `1990`. Any other text stays as it is.

Fields that a version doesn't know stay where they are, in the first line, in a person and in each value. A file with a higher version
number isn't opened and isn't changed. A file that is cut off or damaged gives a message. If only a picture is damaged, only the picture is
left out.

A picture is cut to a square of at most 192 pixels, which is about 5 to 10 KB, because every save stores the whole book.
10,000 people without pictures are about 2.4 MB.


## Merging

`merge(base, one, other)` goes person by person and field by field, and gives the same bytes whichever side comes first.

- Different fields that both sides changed are both there. That goes for the parts of a name and of an address too.
- If both changed the same number, address or date, there are two of them, one below the other.
- If both changed the same part of a name, one shows. The other is offered below the person, and you use it or leave it out.
- Notes are merged by line. Lines that both changed are both there.
- Two labels for the same number become one, such as `home / office`.
- Somebody who was deleted on one side and changed on the other stays, with the change. Giving somebody a star counts as a change, and
  losing a label does not.
- If both wrote down the same new number, it is there once. Two new labels with the same name become one.

While a book is open and another computer saves it, the two are merged at once. The field you are typing in keeps what you typed. Undo only
takes back what was done here.


## People who are in the book twice

"Duplicates" shows people with the same email address, phone number or name, each group with what they have in common. The same phone
alone isn't enough, as people live together, so the names have to fit too. Different birthdays, or Jr. and Sr., keep people apart.

Nothing is joined without you. You see both side by side and next to them what they would be together. Joining keeps every value. What is
the same is there once, a number with its country wins over one without, and another name becomes a field "also called". The other person
goes to "Deleted", and you can undo it.


## Finding

A search looks at names first, then at companies and addresses, then at everything else, and shows what it found. `jose` finds José and
`lukasz` finds Łukasz. A number is found however it is written, so `0171 23`, `+49 171 23` and `17123` all find `0171-2345678`.

People are sorted in the way of your browser's language. Chinese names have letters by their sound if that language is Chinese, Korean and
Japanese ones have their own letters, and a Japanese name is sorted by how it sounds if that is written down.


## Files of other programs

**vCard** 2.1, 3.0 and 4.0 are read as Google, Apple, Outlook and Android write them. That includes folded lines, quoted-printable, other
character sets, labels in `X-ABLabel`, groups, and pictures inside the file. A picture that is only a link stays a link and isn't fetched.
Writing makes 3.0 or 4.0. Two fields of our own, `X-ALLODIAL-FIELD` and `X-ALLODIAL-ALSO`, hold what vCard has no place for.

**CSV** from Google and Outlook is known by its column names, in English and for the most common columns in several other languages. In the
window you see the first rows and can change what each column is. A day such as 3/4/1980 can be read two ways, so you are asked which one.
Writing uses Google's columns. A cell that a spreadsheet could run as a formula gets a `'` in front, and reading it again takes that off.
Pictures and unknown vCard lines don't fit into a table.

After an import you are told how many people came in and what didn't. People who are in the book already, exactly the same, are left out and
counted.

**A text** such as the end of an email or an address block can be pasted into the form. What is found in it is shown first, each line with
a tick, and only what you leave ticked is filled in. It knows the usual shapes of addresses in Europe and North America, and guesses the rest.

**A QR code** has a person as a vCard 3.0, for the camera of a phone. Notes and pictures aren't in it. If it would be longer than 600 bytes,
websites go first, then all but the most important addresses and numbers.


## For other programs

None of these open a window or change anything.

```js
const look = Contacts.lookup(bytes, moreBytes);   // one or more books, read once
look.find('an ru', { limit: 8, has: 'email' });   // the best matches first. `has` can be email, phone or address
look.emails('an', { limit: 8 });                  // for a line with addresses: { id, name, address, label }
look.byEmail('ana@example.org');                  // who that is, or null
look.byPhone('+34 600 123 456');
look.get(id);
```

A person is `{ id, name, company, emails: [{ label, address }], phones: [{ label, number }], addresses: [{ label, lines }], favourite }`.
Deleted people are never in it. Who starts with the letters comes before who only has them somewhere, and among equals favorites come
first. `find('')` gives everybody in order, favorites first. Keep `look` while somebody types, as making it reads the whole book.

`Contacts.open(element, file, { person: id })` opens a book at a person. `Contacts.askCsv(bytes, name)` shows the preview of a table and
gives what was chosen or null, and `Contacts.readCsv(bytes, name, chosen)` makes a book out of it. `Contacts.given.upcoming(people, today)`
gives the birthdays and other dates that come next.


## Keys

`/` or any letter searches, `Alt+N` adds somebody, the arrows go through the list, `Enter` goes to the person and `F2` edits. `Space` and
`Shift` with the arrows choose several, `Delete` deletes, `Ctrl+Z` undoes and `Ctrl+P` prints. `?` shows all of them.


## What is missing

- There is no connection to a phone or to an address book on a server. A phone gets people through a file or a QR code.
- People can't be shared one by one with somebody else. A whole book can.
- A list of labels has no order of its own. It is sorted by name.
- You can't look at an older version of one person alone. Drive's history has the older versions of the whole file.
- An import through Drive's own menu shows no preview of the columns. The one inside a book does.
- The words in the window are English. Dates and sorting follow your browser.

A book of 150 people opens in about 140 ms, a letter in the search shows after about 19 ms, and the page then holds 6 MB. `PROGRAMS.md` says how that was measured.


## Tests

`node web/contacts/tests/run.mjs` runs all of them, two at a time.

| Test | What it does |
| --- | --- |
| `file.mjs` | There and back, files cut off at every third byte, thousands of damaged ones, what a newer version wrote |
| `merge.mjs` | Thousands of random edits on two sides, both ways round, where nothing that was typed may be lost |
| `together.mjs` | Two to four open books that save and take in each other's changes until all are the same |
| `people.mjs` | Searching, order, joining without losing anything, birthdays, the functions for other programs, and 10,000 people |
| `cards.mjs` `tables.mjs` | vCards and tables as other programs write them, random ones there and back, broken ones, pasted texts |
| `qr.mjs` | The values in ISO/IEC 18004, and codes of all sizes read back by OpenCV if Python has it |
| `live-list.mjs` `live-person.mjs` `live-files.mjs` | The page in a headless browser with real keys and a mouse |
