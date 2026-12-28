# Allodial Photos

Photos shows the pictures and videos that are in Drive, by the day they were taken. A photo stays an ordinary file in its folder.
Nothing is copied or moved to show up here, and if you delete a picture here, you delete the file. Drive can bring it back.

You open Photos from the side bar of Drive. It also has a page of its own, `web/photos/index.html`, with made-up pictures that are only
in memory. Everything happens on your computer. No picture is sent anywhere to find out what is in it, and there is no map, as a map
would tell a server where you were.


## The parts

| File | What is in it |
| --- | --- |
| `format.js` `merge.js` `book.js` | The file with albums, favourites and captions, how two versions become one, and an open one with undo and saving |
| `read.js` `write.js` | What a picture or a video says about itself, and how that is changed or taken out |
| `dates.js` `towns.js` `find.js` | Dates in names and in plain words, the towns, and searching |
| `learnt.js` | The files with what was learned from the pictures |
| `edit.js` `layout.js` | The sums for editing, and where each picture stands |
| `given.js` | What Drive asks for without opening Photos |
| `unzip.js` `takeout.js` | Large zip files, and what comes out of Google Photos |
| `ui.js` `library.js` `known.js` `grid.js` `editor.js` `viewer.js` `albums.js` `bring.js` `photos.js` | What you see |
| `photos.css` | How it looks |
| `drive.js` | What Photos gets to see of Drive |
| `stand.js` `page.js` `page.css` | A Drive in memory, and the page of its own |

Everything down to `takeout.js` also loads in Node. A page loads `art.js` and `zip.js` and then these in the order of `web/index.html`.


## Three kinds of files

What you did and what Photos learned are apart, because the first can't be made again and the second can.

| File | What is in it | If it is lost |
| --- | --- | --- |
| `Photos.alphotos` | Albums, favourites, captions, corrected dates, what is archived | Drive has its older versions |
| `Pictures.alfacts` | Date, size, camera and place of every picture | Photos reads the pictures again |
| `Pictures ….alpreview` | A very small picture of each, up to 600 in one file | Photos makes them again |

The last two are in the folder `Previews of Photos`, beside `Photos.alphotos`. They are synced like any file, so another computer shows
the timeline without fetching the pictures. For 20,000 pictures they have about 22 MB in all.

They are written after each 600 pictures, a minute after the last change, and when you close Photos. Small pictures are written before the
index that points to them. When a picture is gone for good, its small one is taken out the next time Photos opens. Older versions of
these files stay as long as Drive keeps older versions.


## Photos.alphotos

UTF-8, with one line of JSON for each thing. The first line says what it is. Then come the albums and then the pictures, both sorted by id.
The same content is always the same bytes, and only what is there is written down.

```
{"alphotos":1,"lines":2,"out":["folder id"],"seen":{"kd0abc":3}}
{"album":"k3m9x2abcdef","name":"The coast","cover":"id","by":"own","made":1760000000000,"pics":[["id","V"],["id","k"]]}
{"pic":"id","star":1,"note":"The jetty","when":"2018-06-26T10:00:00","place":[47.3,8.5]}
```

**The first line** has the version, how many lines follow, `out` with the ids of folders whose pictures stay out of the timeline, and
`seen` for merging.

**An album** has `name`, `note`, `cover` with the id of a picture, `made` with the time in milliseconds, and `pics`. It is sorted by date
unless `by` is `own`. Then each picture has a short text of digits and letters, and the pictures are in the order of these. To move one,
only its own text changes.

**A picture** has the id of its file in Drive, and

- `star` for a favourite and `hide` for one that is archived
- `note`, the caption, which can have several lines
- `when`, a date you gave it, as the clock at the place had it. A date without a time is `2018-06-26`
- `also`, dates that somebody else gave it at the same time
- `place`, latitude and longitude
- `was`, the first 16 digits of the hash of the original, if it was edited here

A picture that nothing was said about isn't in the file. Fields that a version doesn't know stay where they are. A file with a higher
version, or with a kind of line that isn't known, isn't opened, so nothing in it gets lost. A file that is cut off is refused.


## Merging

It goes picture by picture and album by album, and follows [PROGRAMS.md](PROGRAMS.md).

- What only one side changed is in the result.
- An album has the pictures that either side added. What one side took out stays out.
- Each picture has its own place in the order, so two computers that move different pictures both get what they wanted.
- Captions go line by line. If both changed the same line, both are there.
- If both gave an album another name, it has both, with ` / ` between them. If both gave a picture another date, one of them counts and the
  other is in `also`.
- If one side deleted an album and the other put something into it, the album stays.
- If two computers each made a `Photos.alphotos` before they knew of each other, the one with the smaller id takes in the other.


## Pictures.alfacts and the small pictures

The index has the version, the files with small pictures as `[name, id]` and the cameras in its first line. Each other line is a list for
one picture. What is empty at its end is left out.

```
{"alfacts":1,"lines":1,"packs":[["k3m9x2","id"]],"cameras":["Pixel 8"]}
["id","9f86d081884c7d65",1709649012,1,4032,3024,"","8ac69b",1,1,38.71667,-9.13333,0,60,1]
```

In this order they are the id, the beginning of the SHA-256 of the content, the date in seconds, where the date is from, width, height, the
kind (`screen` for a screenshot), two colours to show until the picture is there, the number of the file with its small picture, the
number of the camera, latitude, longitude, the length of a video, the time zone in minutes, 1 if the zone is known, why there is no small
picture, and what a newer version added.

A date is from the picture (1), from a video (2), from the name of the file (3) or the time when the file came (4). It is 10 more if only the
day is known. What the index says about a picture counts as long as the content of the file is the same.

A file with small pictures begins with a line for itself and one for each picture, as `[id, content, bytes]`. After an empty line come the
pictures as WebP, one after the other, with 144 pixels on the short side.


## What Photos sees of Drive

`Photos.open(element, file, options)` works as in [PROGRAMS.md](PROGRAMS.md). `options.drive` is an object that `drive.js` makes. `stand.js`
has the same in memory. Without it Photos shows no pictures.

```
drive.readonly            // an older version of Photos.alphotos is shown
drive.keeps               // for how many days Drive keeps older versions, 0 for ever
drive.list()              // [{ id, name, size, time, is, dirs, folder, state }] for pictures and videos. `is` stands for the content
drive.has(id)
drive.folderName(id)
drive.watch(f)            // calls f when something changed, and gives a function that ends it
drive.get(id, progress)   // the content as a Blob
drive.adder()             // { add(path, name, blob) → { id, name, done }, done() }, for many files at once
drive.save(id, blob, name)
drive.remove(ids)  drive.bringBack(ids)
drive.versions(id)        // [{ t, is, size, act, name }]
drive.back(id, is)        // goes back to the version with that content
drive.own                 // the files with what was learned: list(ending), read(id), write(id, bytes), make(name, bytes), remove(ids)
```

What `open` gives also has `look()`. Drive calls it when any file has changed.


## Dates

Photos takes the date that the camera wrote into the picture. If there is none it looks at the name of the file, such as
`IMG_20240305_143012.jpg`. If that says nothing either, it takes the time when the file came into Drive. The details say which it was, and a
search for `undated` finds those of the last kind.

A picture has the time of the clock where it was taken, so a photo from the evening stands in the evening wherever you look at it. Most
videos only have the time in Greenwich, and that is shown by the clock of your computer.


## Places

Photos has a list of towns to say near which one a picture was taken. It is made from Natural Earth, populated places 1:10m, version
5.1.2 (naturalearthdata.com), which is in the public domain. It has 150 kB. Smaller places aren't in it, so it says how far away the town
is. Some borders and names are disputed, and the ones here are those of Natural Earth.


## Editing

A picture that you edit is written into the same file as a new version. Date, camera and place stay in it, unless you leave out the place.
Going back to the original is one click, as long as Drive has that version. **Drive keeps older versions for the time that you chose under
Storage, and after that the original is gone.** Save a copy if you want to keep both.

If you only turn a JPEG, just the note in it that says how it stands is changed, and the picture isn't compressed again. Everything else is
compressed again with a quality of 92 of 100. Colours outside of sRGB become the nearest ones in it.

`Save a copy without details` takes out everything but the picture itself, without compressing it again, and reads the copy to check. It works
for JPEG, PNG, WebP, GIF, HEIC, AVIF and most videos, and says so if it can't. A film that a phone put behind a picture goes too.


## Bringing pictures in

You can add files and whole folders, or drop them on the window. Loose pictures go into `Photos` and there into a folder for the year. A folder
keeps its folders. A picture that is in Drive already doesn't come a second time. In the end Photos says how many came, and what didn't
come and why. One click undoes all of it.

From Google you get zip files at takeout.google.com. Choose all parts together, as the description of a picture can be in another part. Photos
finds the description of a picture by its name in the ways that Google cuts off and numbers names. It takes the caption, the favourite, the
archive and the albums, and the date and the place if the picture doesn't have its own. If you corrected a date at Google, that one counts.


## Limits

- HEIC pictures show only in a browser that can show them, and most can't. They are kept as they are, and their date and place are read.
- There is no backup from a phone yet.
- The first time, Photos has to fetch every picture once. That goes on while you use it, and it continues where it was if you close it.
- Videos over 200 MB aren't fetched only to make a small picture. They have their name and the date of the file.
- Files over 1 GB aren't compared when they come in, so such a file can come twice.
- Copies are found if they have exactly the same content. A smaller or an edited copy isn't found.
- A picture in motion from an iPhone shows as a picture and a video. From other phones the film is inside of the picture and isn't shown. If you
  edit such a picture, other than to turn it, only the original still has the film.
- There is no editing of videos, and nothing finds people or things in pictures.
- Seasons in a search are those of the north.
- The words in the window are English.


## Keys

The arrows go through the pictures, `Enter` opens one, `Space` chooses it and `Shift` with the arrows chooses several. `+` and `-` change the
size. `/` searches, `F` is for favourites, `L` for albums, `A` archives, `I` shows the details, `E` edits, `R` turns, `Delete` deletes and
`Ctrl+Z` undoes. `?` shows all of them.


## Tests

`node web/photos/tests/run.mjs` runs all of them, two at a time.

| Test | What it does |
| --- | --- |
| `read.mjs` | What pictures and videos say about themselves, damaged ones, dates, towns, editing sums and the layout |
| `format.mjs` | There and back, files cut off and damaged, what a newer version wrote, 20,000 pictures |
| `merge.mjs` | Thousands of random edits on two sides, both ways round |
| `together.mjs` | Several open windows that take in each other's changes until all are the same |
| `takeout.mjs` | Zip files, and the names in exports from Google |
| `look.mjs` `albums.mjs` `edit.mjs` `bring.mjs` | The page in a headless browser with real keys, a mouse and fingers |
| `inside.mjs` | Photos in Drive with its made-up files |
| `many.mjs` | 20,000 pictures, with the time that opening, scrolling, jumping and searching take |
