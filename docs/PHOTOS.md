# Allodial Photos

Photos shows the pictures and videos that are in Drive, by the day they were taken. A photo stays an ordinary file in its folder.
Nothing is copied or moved to show up here, and if you delete a picture here, you delete the file. Drive can bring it back.

You open Photos from the side bar of Drive. It also has a page of its own, `web/photos/index.html`, with made-up pictures that are only
in memory. Everything happens on your computer. No picture is sent anywhere to find out what is in it, and there is no map, as a map
would tell a server where you were.


## The parts

| File | What is in it |
| --- | --- |
| `format.js` `merge.js` `book.js` | The file with albums, favorites and captions, how two versions become one, and an open one with undo and saving |
| `read.js` `write.js` | What a picture or a video says about itself, and how that is changed or taken out |
| `dates.js` `towns.js` `find.js` | Dates in names and in plain words, the towns, and searching |
| `learnt.js` | The files with what was learned from the pictures |
| `edit.js` `layout.js` | The sums for editing, and where each picture stands |
| `given.js` | What Drive asks for without opening Photos |
| `plan.js` | What a slide show does next, and what it loads when |
| `unzip.js` `takeout.js` | Large zip files, and what comes out of Google Photos |
| `../shrink.js` | Makes the small pictures in a worker, since on a page encoding one can wait a second for the page to be idle |
| `ui.js` `library.js` `known.js` `grid.js` `editor.js` `viewer.js` `albums.js` `show.js` `bring.js` `photos.js` | What you see |
| `photos.css` | How it looks |
| `drive.js` | What Photos gets to see of Drive |
| `stand.js` `page.js` `page.css` | A Drive in memory, and the page of its own |

Everything down to `takeout.js` also loads in Node. A page loads `art.js` and `zip.js` and then these in the order of `web/index.html`.


## Three kinds of files

What you did and what Photos learned are apart, because the first can't be made again and the second can.

| File | What is in it | If it is lost |
| --- | --- | --- |
| `Photos.alphotos` | Albums, favorites, captions, corrected dates, what is archived | Drive has its older versions |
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
{"alphotos":1,"lines":2,"out":["folder id"],"seen":{"kd0abc":3},"show":{"secs":10,"turn":"zoom"}}
{"album":"k3m9x2abcdef","name":"The coast","cover":"id","by":"own","made":1760000000000,"pics":[["id","V"],["id","k"]]}
{"pic":"id","star":1,"note":"The jetty","when":"2018-06-26T10:00:00","place":[47.3,8.5]}
```

**The first line** has the version, how many lines follow, `out` with the ids of folders whose pictures stay out of the timeline,
`seen` for merging, and `show` for the slide show. Of its settings only those that aren't as always are written down.

| In `show` | What it can be | As always |
| --- | --- | --- |
| `secs` | How many seconds a picture stays, 2 to 3600 | 7 |
| `order` | `mixed`, `old` for the order of the album or by date, `new` for the newest first | `mixed` |
| `turn` | `fade`, `zoom` or `cut` | `fade` |
| `fill` | 1 to fill the screen, 0 to show all of a picture | 0 |
| `pairs` | 1 to put two upright pictures side by side | 1 |
| `films` | 0 to play videos to their end, a number of seconds to stop after, -1 to leave them out | 0 |
| `says` | `none`, `place` for date and place, `note` for the caption, `album` | `place` |
| `clock` | 1 to show the time | 0 |
| `again` | 1 to go round again | 1 |

**An album** has `name`, `note`, `cover` with the id of a picture, `made` with the time in milliseconds, and `pics`. It is sorted by date
unless `by` is `own`. Then each picture has a short text of digits and letters, and the pictures are in the order of these. To move one,
only its own text changes.

**A picture** has the id of its file in Drive, and

- `star` for a favorite and `hide` for one that is archived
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
- Each setting of the slide show is on its own.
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
kind (`screen` for a screenshot), two colors to show until the picture is there, the number of the file with its small picture, the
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
compressed again with a quality of 92 of 100. Colors outside of sRGB become the nearest ones in it.

`Save a copy without details` takes out everything but the picture itself, without compressing it again, and reads the copy to check. It works
for JPEG, PNG, WebP, GIF, HEIC, AVIF and most videos, and says so if it can't. A film that a phone put behind a picture goes too.


## Bringing pictures in

You can add files and whole folders, or drop them on the window. Loose pictures go into `Photos` and there into a folder for the year. A folder
keeps its folders. A picture that is in Drive already doesn't come a second time. In the end Photos says how many came, and what didn't
come and why. One click undoes all of it.

From Google you get zip files at takeout.google.com. Choose all parts together, as the description of a picture can be in another part. Photos
finds the description of a picture by its name in the ways that Google cuts off and numbers names. It takes the caption, the favorite, the
archive and the albums, and the date and the place if the picture doesn't have its own. If you corrected a date at Google, that one counts.


## Slide show

The button with the triangle plays what you are looking at, with the settings from last time. `Slide show…` in the menu opens the settings.
You can choose everything, the favorites, this year, this day in all years, a trip, one or more albums, or what you searched for or chose
before. A trip is some days in a row with pictures from far away from where most of yours are.

**What it shows.** Shuffled means that nothing comes a second time until all were there, and then the order is a new one. Exact copies show
once. A new picture in an album that is playing joins in after one or two others. Videos play to their end unless you say otherwise. A GIF,
or a WebP or PNG that moves, stays for whole rounds, at least one and at least as long as a picture. All of a picture is in sight, with a
dark, soft copy of it behind it, and the slow zoom doesn't cut anything off unless you fill the screen. If your computer is set to less
motion, pictures change without fading.

**What is kept where.** How it looks is in `Photos.alphotos`, so it is the same on each computer. The sound, when it ends and what was
shown last stay in the browser, as a television in the living room and a computer at a desk need different ones.

**Loading ahead.** Drive gives a file as a whole, so a video has to be here before it can begin. The plan measures how fast files arrive,
and takes less than the average if that changes much. From the size of a video it works out when to begin, with half of the time again as a
margin. One large file and one picture are on their way at the same time, so a long video doesn't hold up the pictures. If a video isn't
there in time, the next pictures go first, and it comes as soon as it is there. The picture on the screen stays until another one is ready.

**Memory.** All files together have at most 300 MB, or 200 MB and 120 MB on computers with up to 4 GB and 2 GB. Browsers other than
Chromium don't say how much there is. A single file can have two thirds of that. Larger ones are left out, and the settings say how many.
Pictures are made as small as the screen, so a few hundred of them stay for the next round and aren't fetched again. Without a connection
it goes on with these.

**All day.** The screen stays on for as long as the browser allows it. In a hidden window everything rests. A file that can't be shown is
left out for an hour. The time and the text move a little every minute, so that they don't leave a mark on a television. It can end at a
time or after some hours.

Drive keeps a file in pieces of 1 MB, and they could be had one by one. Browsers can only play pieces of a video that was written for that,
which those of phones and cameras aren't. They would have to be written anew while they arrive, so videos are fetched as a whole.


## Limits

- A slide show with many videos that goes on all day fetches them again in each round, as they don't fit into memory. In a simulated day, 900
  files with 75 videos of 5 to 155 MB made about 80 GB.
- A browser may want you to press something before there is sound. Until then the slide show goes on without, and says so.
- On an iPhone a slide show fills the window and not the screen, and the volume is that of the phone.
- HEIC pictures show only in a browser that can show them, and most can't. They are kept as they are, and their date and place are read.
- There is no backup from a phone yet.
- The first time, Photos has to fetch every picture once. That goes on while you see it, rests while another tab or app is in front, and continues where it was if you close it.
- With 10,000 pictures that were all read before, it opens in about 820 ms, and the page holds 20 MB beside the small pictures. `PROGRAMS.md` says how that was measured.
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
size. `/` searches, `F` is for favorites, `L` for albums, `A` archives, `I` shows the details, `E` edits, `R` turns, `Delete` deletes and
`Ctrl+Z` undoes. `?` shows all of them.

In a slide show the arrows to the sides go on and back, `Space` or `Enter` pauses, `S` changes the sound and `Escape` ends it. The arrows up
and down go to the buttons, so the remote control of a television is enough. On a phone you swipe, and a tap shows the buttons.


## Tests

`node web/photos/tests/run.mjs` runs all of them, two at a time.

| Test | What it does |
| --- | --- |
| `read.mjs` | What pictures and videos say about themselves, damaged ones, dates, towns, editing sums and the layout |
| `format.mjs` | There and back, files cut off and damaged, what a newer version wrote, 20,000 pictures |
| `merge.mjs` | Thousands of random edits on two sides, both ways round |
| `together.mjs` | Several open windows that take in each other's changes until all are the same |
| `plan.mjs` | Slide shows over slow and jumpy connections, without one, and over a day, in simulated time |
| `show.mjs` | The slide show on the page, with real videos and moving pictures, and an hour of it in some seconds |
| `takeout.mjs` | Zip files, and the names in exports from Google |
| `look.mjs` `albums.mjs` `edit.mjs` `bring.mjs` | The page in a headless browser with real keys, a mouse and fingers |
| `inside.mjs` | Photos in Drive with its made-up files |
| `many.mjs` | 20,000 pictures, with the time that opening, scrolling, jumping and searching take |

`web/tests/show.mjs` plays one in Drive with real encrypted files and a host that goes away.
