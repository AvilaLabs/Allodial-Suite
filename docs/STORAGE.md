# How the files are kept

This is what is built. It is for one person with several computers. [SHARING.md](SHARING.md) has what comes later, when there is more
than one person.


## 1. What there is

You have a folder on each of your computers, or a page open in a browser, and a host somewhere that all of them can reach. The host keeps two kinds of
things and knows how to do very little with them. It can store one and it can give it back. It has no way to change one.
One kind it can also delete, if somebody asks who has your key, and only 30 days later.

A *piece* is a part of a file, sealed and filled up to 64 KB or 1 MB. A file is cut into as many as it needs.

A *lane* is what one computer has to say, as a row of blocks of 1 KB. While the program runs, it adds a block every ten
seconds. If something changed, the block says what. If nothing did, the block is filler, and from outside the two look the same.

After each piece it stores, the program sends one more block without waiting. If you add a thousand files, your other computers would
otherwise hear of them a few at a time, every ten seconds. There is one for each piece whether or not it is needed. The
host has seen the pieces already, so counting the blocks tells it nothing more.


## 2. The key

The suite uses your Allodial Key. Your seed gives a separate key for encryption to each program that asks for one, and the suite has one of those. Every
other key in here is a hash of that one, with a different label for each use. Nobody can get from it to the everyday key that you sign in with, or to
your words.

You can open Drive in one of these ways.

- **With the Allodial Key app.** Drive makes a key pair that it uses once, and opens a page of the app with the public half in the link. The app asks you,
  and seals the encryption key for that public half. The browser carries the answer back behind a `#`, and that part of an address isn't sent to any server.
  Drive takes it out of the address bar at once, and only the program that asked can open it. The app has to be on the same computer. How it answers is in
  section 12 of its protocol. If you say no there, Drive hears of it and stops waiting. The released app doesn't have that part yet.
- **With another computer of yours.** The new one shows a code, and you type it where Drive is open. This is for a computer that has a different Allodial Key,
  or none.
- **With 12 words.** Drive makes them, you write them down, and it asks you for three of them. They are there because the released app can't open Drive
  yet, and will be removed once it can.

**The key is never written down where somebody could read it.** The notes of Drive are encrypted, and take the key to open. A browser has no safe place for
a key, so it asks you each time Drive starts, and forgets it when you close the last window. The desktop app has the keyring of your system, which opens
with your login. It keeps a random key there and encrypts Drive's key with that. If there is no keyring, the app asks you each time as well. The folder on
your computer gets the key from the app once Drive is open, and does nothing before. The test words are the exception, since everybody knows them.

**The key can change.** That happens when you replace your everyday key, and also when you add a seed. Drive then goes on under the new one, which section 9
is about. The keys before it are at the host, encrypted under each newer one, so older files open too and you only need the newest. Next to each version
is a short mark of the key it is under. A mark and not the number that Allodial Key counts with, because two keys can have the same number after you add a
seed. The number is in the notes, so that Drive knows which earlier key to ask for. It only asks for one that isn't in the answer, since your signing
device may want you to confirm each of them.

**An answer doesn't say who made it.** Somebody else who uses your computer could take the port of the app before you start it, and answer with a key of
their own. If Drive used that, they could read everything you put in. So Drive checks each answer before it does anything with it.

- If it has a key already, that exact key has to be in the answer. Nobody else can put it there. If it's missing, Drive offers to ask for that one, and if it
  still doesn't come, it changes nothing.
- If it has none, it opens what is under the new key, shows you how many files there are and what the last ones are called, and asks if they are yours. If
  there are none, it asks if your own Allodial Key answered. Until you say yes, it writes nothing down and sends nothing to the host. This happens once in
  each browser.

That a key is in use at the host already proves nothing, because anybody who can reach the host can store something under a key of their own. The second
check depends on you. If somebody answers the very first time, and you say yes, Drive can't notice. On a computer you share, start Allodial Key yourself first.

If nobody has used any of the keys in the answer, and there are numbers without a key, Drive asks whether you have used it before. Then it asks the app for
the earlier ones, one at a time.

### Letting another computer in

If you have a signing device, all your computers get the same everyday key from it. Drive opens on each of them with the same files, and you need none of
this. Without a signing device your seed stays on one computer, so a second one can't have the same key. Then the first one lets it in.

1. The new computer makes a code of 16 letters and digits, which are 80 random bits, and a key pair that it uses once. It leaves the public half at the host,
   sealed under a key made from the code. The name of that piece is made from the code too.
2. You type the code on a computer where Drive is open. It gets the public half, makes a key pair of its own, and seals Drive's key under what the two pairs
   have in common together with the code. It leaves that at the host.
3. The new computer opens it, shows you which files it found, and asks if they are yours. Before you say yes it writes nothing down.

The host never gets the code. It can't read what the two leave there, and it can't put a public half of its own in place of the real one unless it guesses the code
within ten minutes. Somebody who sees the code later gets nothing out of what the host kept, since that takes the secret half as well. A code works once and
for ten minutes. Both pieces are removed after it.

Whoever shows you a code gets everything if you type it. Drive says so there, and no program can check for you whose computer it is.

The desktop app then keeps the key in the keyring like any other. A browser has no place for it. If that computer has an Allodial Key of its own, Drive
offers to use it from then on. It leaves a copy of Drive's key at the host, sealed under the key that this Allodial Key gives, and each start takes one yes in the app.
Since anybody could have answered in place of the app, Drive asks you first whether you said yes in its window. It refuses an Allodial Key that already opens
other files. If you have several keys, the newest one decides, because a stolen computer still has the older ones and could leave a copy of something else under them. If there is no Allodial Key on that computer, you let it in again at each start.


## 3. Saving a file

The program looks through the folder. If a file is new or has changed, it cuts it into pieces, seals them under a fresh key for that
version, and sends them. Only when all of them are stored does it write down that there is a new version, first on your own disk
and then in its lane.

A version names the version it was made from. If you edit a file on two computers before they hear of each other, there are
two versions made from the same one, and the program can see that neither replaces the other. It keeps both. The newer one
has the name and the other is put beside it, as "notes (other version, 2026-12-27, 1a2b3c4d).txt".

If it is a document or a spreadsheet, the next page that is open puts both together. The new version names both as the ones it was made from, and
the file beside it goes away. Several computers can do this at the same moment, because they all get the same bytes.

Deleting a file is a version too, one that says the file is gone. The old versions are still at the host, so all of it can be taken back.

Old versions don't stay forever unless you want that. One that was replaced or deleted more than 30 days ago is removed the way section 4 says. You can make
that a year on the page, or tell Drive to keep everything. Your computers tell each other what you chose. The version in use always stays, however
old it is.

Docs and Sheets save every few seconds while you write, and each save is a version. Nobody wants hundreds of those, so one that was saved less than ten minutes after
the version it was made from says that it goes on from that one. A day later the one before is removed, and what is left is the last save of each stretch of writing. If you
write for longer than an hour, one stays for each hour.

The in-between saves are needed for one more thing. If you wrote on a laptop without a connection, your edits can only be put together with the others by way of the
version that laptop saw last. With an older one, everything written in between would be in the document twice. So the versions from the day on which one of your
computers was last on are kept for a week. If it comes back later than that and the version is gone, you get both documents and choose.


## 4. Removing something for good

On the page you can remove a deleted file for good, or the old versions of all your files. Drive says so in the lane, so none of your computers offer
them any more, and then asks the host to let their pieces go. What is in use now is never removed this way.

The name of a piece is a hash of a secret that only somebody with your key can work out. To let a piece go you show the host that secret, so nobody else can ask for
it. The host marks the piece and deletes it 30 days later. Until then any of your computers can take that back, and each of them does
so once a day for every piece that is still needed. That is why a thief with one of your computers can't destroy your files. You have 30 days to
notice, lock the computer out and go back to how things were before.

If you change your mind, you can undo it right away, or go back in time to before you removed it. After 30 days it is gone, and the words don't
bring it back either. The same goes for old versions that Drive removes by itself, so going back in time can reach a little further than the history does. A computer that is still set to put back something the host has already deleted marks it as gone again.

What a document saves while you write would take a lot of room if all of it stayed a month longer. So the program can tell the host, when it stores a piece, that
it probably isn't needed for long. The host deletes such a piece one day after it was let go and not 30. As soon as one of your computers says
that it stays, which happens ten minutes after you stop writing, it is a piece like all others, and nothing can turn it back. A thief could destroy the last few minutes of your
writing this way, and nothing before that.

What is in the folders of your computers isn't touched by any of this.


## 5. Reading what the others did

Each lane has a new name every day. The name is a hash of the key, the number of the computer and the date, so your computers can work out where to look
and nobody else can. A key has room for 64 computers at a time.

When all 64 numbers have been used, a new computer takes the one that has been quiet the longest, for three days at least. It has to have read
everything the last owner said. If the host lost some of that, the number isn't given away until you change the key. Otherwise the new computer
goes on in the same lane and says everything it knows again. If the last owner comes back it finds
blocks that it didn't write, and does what section 8 says, so nothing of its work is lost. If all 64 really are in use, a new computer still gets
everything, and says that it can only receive.

A block says where in the row it belongs. If one is missing there is a hole, and the reader says so in its own next
block. The writer also reads its own lane back. If the host said it stored a block and didn't, the writer sends it again. If the
writer is gone, another computer that knows what was in it says it again after an hour.

The date comes from the host, because every computer has to look in the same place. If the host's clock is within two days of yours it doesn't
matter that it is off, since lanes are read from a few days before and after. If it is further off than that, the program stops and
tells you that one of the clocks is wrong. If they never agreed since the folder was set up, it does sync, but it doesn't call
anything safe until they do. Then it says everything again.

A new computer looks which numbers are free. It looks as far ahead as either clock says, or it could take one whose owner wrote in days that
aren't here yet for the host. The first computer that changes the key does the same, since what it hasn't read won't count any more.

The program calls a file safe when its pieces are stored and it has read its own lane back and found everything there. Until then it
says what is still waiting, and why.


## 6. Changing the folder without losing anything

Before a downloaded file goes into the folder, every byte of it is checked. The file it replaces is not deleted. It is moved aside for ten
minutes, and if some program was still writing to it, it comes back under another name.

A downloaded file can only be read by you, unless the one it replaces was open to others.

A file that changed since the program last looked is never replaced. Neither is one that the program doesn't know. If a folder can't be read, or a
disk isn't plugged in, nothing in it counts as deleted. One file that can't be changed doesn't hold up the others.

The program can be stopped at any moment. It writes down which files it is about to touch before it touches them. When it starts again it knows which
ones it can't be sure about, and it treats those as new files, so the worst that happens is a second copy.


## 7. Coming back from the words

Once a month each computer leaves a backup at the host, with the list of all files and versions and how far it had read each lane. It only does
this once everything in the list has also been said in its lane.

A new computer needs the words and the address of the host. It works out the names under which the backups would be, takes the newest from each
computer, reads the lanes from there on, and downloads the files. Adding a second computer and recovering after a fire are
the same thing.

Once a day each computer asks whether the host still has the pieces of the files in its folder, and reads a few back to check them. If some are gone or damaged,
it sends them again. It can't do that for old versions, since it doesn't have those any more.

You can put back one old version of a file, or the whole folder as it was at some moment. The program goes by its own notes for that, so it doesn't
matter what a thief's computer said about the time. Names come back too. What is there now stays in the history.


## 8. A copied folder

If you copy the whole folder to another computer, or put a disk back from an old image, two programs write under one number. Each
of them finds blocks in the lane that it didn't write. It then takes a new number, says everything it knows again, and reads
the old lane as somebody else's.


## 9. A stolen computer

Whoever has your computer unlocked while Drive is open has its key. They can read everything there is and add to it. They can ask the
host to delete pieces, but it waits 30 days with that, and your other computers take it back.

On the page, open Computers and press "It was stolen" beside the one that is gone. You say when you last had it, and Drive moves to the next
key and puts everything back to how it was then. The new key comes from the seed, so it isn't on the stolen computer. For a folder there is
`allodial-drive new-key FOLDER TIME`. Your other computers need the words once to follow, and Drive asks for it when you open it there.

The first computer that moves says so under the old key, and writes down under the new one how far it had read each of the others. A computer that
follows later brings along what was done on it. What it heard from others after that point doesn't count, since it could be the thief. The exception is a
file that you had in the folder there already when it heard of it, as in two copies of one folder. A computer that
hasn't followed yet says so, and calls nothing safe. As soon as it knows, it keeps what you change on it to itself, since the thief could read it under
the old key. It is sent under the new one.

After that the thief hears nothing new and nobody listens to them. What they could read before, they can still read. So can they read what another of
your computers sends in the seconds before it hears of the new key.

Drive takes the new key from where the first one came from. It asks for your words, or for the key that Allodial Key has after you replaced the
everyday key there. Either way the key in use has to come along, or Drive refuses the new one. The app gives the keys it gave before each time, so that
is nearly always so. If your other computers went on with a key from in between, Drive asks the app for those too. It can also be that another computer
isn't done yet, or that it has another key with the same number as one of yours. Drive says so, lets you look again, and only then asks for more keys.

A computer that was let in with a code doesn't get the new key by itself, or the stolen one would get it too. You let the others in again. If one of them opens Drive
with an Allodial Key of its own, that works again from then on.

It can stop at any point, because the connection goes or the computer does. Until everything is written down the old key opens Drive, and after that the new
one does. The tests stop it after each single step.

**Don't put it off.** If you replaced a seed, your signing device can't make the old key any more. Allodial Key on a computer where you used Drive before
still has it, and Drive needs it one last time to go on with the new one. If no computer has it, Drive can't go on under the new key, and you have to
download your files while it is still open somewhere.


## 10. In a browser

The page is a computer without a folder. The same Rust code runs in it, compiled to WebAssembly. A file is sealed in the browser before it is
sent, and it is only fetched when you open it or when its small picture comes into sight.

One worker does this for all the windows of a browser. It is the only part that can connect to anything, and only to the host the page came
from. The page itself can't connect at all.

The worker keeps its notes in the storage of the browser. They are sealed, and nothing is said in the lane before it is written down there. If
the browser is closed in the middle, it goes on where it was. A file that was still being sent has to be added again, and the page
warns you when you close it too early.

A browser may forget its storage. Then the page reads everything from the host again, and the next change you make in it takes a new number. A private window or
Tor Browser does that each time. Nobody runs out of numbers that way, as those of browsers that are gone go to others. The page only takes
one with its first change, so looking at your files uses up none.

You can go back in time on the page, for one file or for everything. If a text is open while somebody changes it on another computer, the new text
shows. If you were typing, both versions are kept and the page asks you which one you want. In documents and spreadsheets, both edits just show up.

Search goes by the names of your files, and by what is in texts, documents, spreadsheets, and Word and Excel files. All of it happens in the browser. The host only sees that the page gets many files at
once. A folder is downloaded as one zip file, which the browser puts together.


**Where the page comes from matters more than anything else here.** Whoever sends the page decides what it does with your key. So the program that
serves it runs on your own computer, and you open Drive there in the browser or in the desktop app. There is no website for it.

There may be one later, for a computer where you can't install anything. It would be able to do less. Its pages would come from another server than the one that has
your files, so that nobody runs both. It would be off until you allow it from a computer of yours, and there would be folders it can't open.

**The desktop app** shows the same page in the web view that comes with the system. The page is inside the program and has an address that only exists there, so
it doesn't come from a server and there is no port that another program could take. Drive's page can't go anywhere else in that window. A link opens in your
browser.

The app can also keep a folder on the computer the same. That is the folder of section 6 with a number of its own, so on the Computers page it is beside the app.
The page gives it the key, and the next one after a computer was stolen. The key is then in the hidden `.allodial-drive` of that folder too, and the files in the folder aren't
encrypted. If you stop keeping it, the key and the notes are deleted there and the files stay. The folder is only looked after while the app is open.


## 11. What the host learns

It sees sealed blocks and pieces, and names that look random. It doesn't see contents, file names, folders, or how many files there are.

It does learn these things today.

- How much you store, to the nearest piece. One large file is a row of large pieces that arrive together, so its size can be guessed.
- When you save the contents of a file. A new name or a deletion hides in the steady blocks. Pieces don't.
- That you are writing in a document or a spreadsheet, since those pieces come every few seconds and are marked as not needed for long.
- Which pieces you remove, and that they go together. That tells it roughly how large the removed file was.
- When a page opens a file, and roughly how large the file is. A folder on your computer has everything already and asks for nothing.
- When each computer is on.
- That a computer was let in, from two pieces that are left and removed within a few minutes.
- Which lanes and pieces belong to one person, since they are asked for over one connection. Your computers are also connected with each other this way.
- Where you are, by your internet address, once this runs over the internet. Tor isn't in it yet.

A host that is dishonest can refuse to give things back, or act as if the newest blocks don't exist. It can't make up a file or change one.


## 12. What is missing

- **It only runs on one computer.** The program refuses a host that isn't on the same machine, because the connection has no protection of its own yet.
  So a second computer can't reach it either. Letting one in works, and for now you can only try it with two browsers.
- **The released Allodial Key app can't open it yet.** Until it can, Drive takes words. The program for the terminal only has the public test words.
- **Drive notices a replaced key only when it asks the app.** In a browser that is at the next start. The desktop app with a keyring doesn't ask by itself.
- **An Allodial Key app that is too old** shows its own error, and Drive goes on waiting.
- **The lanes are never cleaned up.** That is mostly filler, about 9 MB a day for a computer that is always on. The program's own notes grow too.
- **There is no limit** on how much somebody stores, and no way to pay.
- **If the only copy is damaged, it is gone.** An old version is only at the host. So is what a computer said shortly before it was stolen, if no
  other computer had heard it. If the host loses that, nobody can bring it back, and only some of it can be noticed.
- **In a browser, the page comes from the program that is also the host.** That is fine while both are on your own computer. Once the host is somewhere else, the two have
  to be separate programs. The desktop app has its page inside of it.
- If none of your computers is on for 30 days after a thief asked the host to delete something, it is deleted. What is in a folder on one of them is still there
  and is sent again.
- Only the page can remove something for good. There is no command for a folder yet.
- Search looks inside files made of text, and in no others yet. A browser has to get each of them from the host once for that, every time you open the page.
- A browser may put a large file that you opened on your disk for a while, without sealing it.
- What you can try now sends a block every second and not every ten, so that you don't have to wait.
- If the host's clock and yours are wrong together, by more than a few days, the program can't tell.
- Links, and the finer rights of files, aren't kept. Only whether a file is a program is.
- Everything has been tried on Linux only, and the page only in Brave, Firefox and the web view of GNOME.


## 13. How it is tested

`core/tests/storm.rs` is a simulator. It has up to five computers and one host, and somebody who writes, edits, renames and deletes files on
them. Programs are stopped in the middle of what they do, the network fails before or after the host did its part, the host throws away blocks it said it
had stored, computers are stolen, folders are copied and put back from old images, and months pass. The key is changed, folders are put back to how they
were, old versions are removed for good and brought back, others go by themselves after 30 days, clocks are wrong by days or by months, and the host loses or damages part of what it has. Every content is unique, so each
one can be followed. At the end these have to hold.

- What nobody replaced or deleted is in the folder, on every computer.
- What was once called safe can be brought back with the words and the host alone, unless nobody has wanted it for 30 days.
- All computers show the same folder, and so does a new one.
- A folder that is put back shows what it did then.

`core/tests/cases.rs` has one kind of trouble at a time. A thief deletes everything, the host loses or damages every piece, a folder can't be read, a
disk isn't there. `core/tests/review.rs` has the faults that a review of the first version found, one test for each, and it has grown since.

`core/tests/web.rs` has two browsers and a folder that change the same files in random ways. All of them have to show the same in the end, and what the page
says about each file has to agree with the folder. One computer after the other
comes and goes in there too, with few numbers for all of them.

`web/tests` runs the real page in a browser without a window, against a real host. It adds, edits, renames, moves and deletes, goes back in time,
locks out a stolen computer, opens Drive with words and with an answer as Allodial Key gives it, goes on with later, earlier and missing keys, gets forged answers and one with 300 keys, lets computers in with a code, looks for the key in the files of the browser, searches, downloads a folder, edits one file in two browsers, writes in a document and a spreadsheet in both at once, takes the host away in the middle, kills the browser while it writes, and sends 1,500 files and one of 200 MB.

`desktop/try.py` uses the desktop app on a screen that nobody sees, with a folder beside it and a keyring of its own, and without one. With the folder of
Allodial Key's repository in `ALLODIAL_KEY`, it and `web/tests` also open Drive with the real app.

No power cut has been tried on a real disk, nor a full disk at the host, nor very large folders.

    cargo test                                                     # about two minutes
    STORM_FROM=1000 STORM_RUNS=50 cargo test --test storm          # other seeds
    node web/tests/run.mjs                                         # the page. It needs Brave, Chromium or Chrome


## 14. Trying it

    rustup target add wasm32-unknown-unknown
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391 in a browser. `web/build.sh` makes the part that runs in there, and it needs a clang that knows WebAssembly.

You also get two folders, `laptop` and `desktop`, and a host in a third. Put files in one and they appear in the other and on the page. The `host` folder is all that
a host would have. Stop it whenever you like, delete the `laptop` folder, and start it again.

    cargo run -p allodial-drive -- history ~/allodial-demo/laptop/letter.txt
    cargo run -p allodial-drive -- restore ~/allodial-demo/laptop/letter.txt 1
    cargo run -p allodial-drive -- rewind ~/allodial-demo/laptop 10m

If you only want the page, use `web` in place of `demo`.

It is a first version. Don't put anything in it that matters to you.
