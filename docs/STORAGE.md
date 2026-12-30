# How the files are kept

This is what is built. It is for one person with several computers. [SHARING.md](SHARING.md) has what comes later, when there is more
than one person.


## 1. What there is

You have a folder on each of your computers, or a page open in a browser, and a host somewhere that all of them can reach. The host keeps two kinds of
things and knows how to do very little with them. It can store one and it can give it back. It has no way to change one.
It can also delete one, if somebody shows the secret that belongs to it, and only 30 days later.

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

It is made from the private everyday key for the name `program:allodial-suite` and the chain code that BIP32 gives beside it. The chain code counts
because of quantum computers. One that is large enough could work out a private key from its public half, but the chain code isn't in the public half and
is never given to anybody. If your key is made from several seeds, both go in for each seed.

    secret = TH("authority/v0/everyday-hash", k_1 || c_1 || ... || k_n || c_n)
    key    = TH("authority/v0/encryption-key-2", secret)

`k_i` and `c_i` are what stands at `m / 75698983' / 0' / 1' / generation' / c0' / c1' / c2' / c3'` of seed `i`, and `TH` is the tagged hash of BIP340.

Allodial Key is the only way to open Drive. If you don't have a key yet, Drive makes one with you, as a Bitcoin wallet does. You write down 12 words, it
asks you to type three of them, and you choose a password. The words are the key. They work in the Allodial Key app too and give the same files there. Drive
forgets them once it is open. From then on the password opens Drive in that browser, and if you forget it you type the words again.

If you have a key already, there are three ways.

- **With the Allodial Key app.** This is also the way for a signing device. Drive makes a key pair that it uses once, and opens a page of the app with the
  public half in the link. The app asks you, and seals the encryption key for that public half. The browser carries the answer back behind a `#`, and that
  part of an address isn't sent to any server. Drive takes it out of the address bar at once, and only the program that asked can open it. The app has to
  be on the same computer. How it answers is in section 12 of its protocol. If you say no there, Drive hears of it and stops waiting.
- **With the key on your paper.** You type it once and choose a password. Drive works out the same thing from the words that the app gives. If your key is made from
  several seeds, the words of one aren't enough, and Drive says so. Then the app is the way, since it puts them together.
- **With another device** where Drive is open. Each reads a code from the screen of the other. How that works is at the end of this section.

**Where the words come from.** They are 128 random bits, which is as strong as the keys of Bitcoin are. Drive takes 512 bits from the random source of
your system, by way of the browser, and hashes them together with when and where you moved the mouse or pressed a key. The first is enough on its own,
and the second is there in case it isn't as good as it should be. If the source gives nothing, repeats itself or hardly changes, you get no key and are
told so. There is no other source that takes its place. A test makes keys in the finished page and works out their words again, from what the browser's
source gave and without the code of Drive. It also breaks the source in several ways and checks that no words appear.

**The key is never written down where somebody could read it.** The notes of Drive are encrypted, and take the key to open. With a password, the notes also
have the key that Drive uses now, sealed under a key made from the password with 1.2 million rounds of PBKDF2, as Allodial Key does it. They never have
the words, so whoever steals the computer and guesses the password doesn't get the next key. If you use the app, the browser keeps no key at all and asks
the app each time Drive starts. The desktop app has the keyring of your system, which opens
with your login. It keeps a random key there and encrypts Drive's key with that. If there is no keyring, it does as a browser does. The folder on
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

### Signing in with another device

If Drive is open on your laptop and you want it on your phone, or the other way round, the two can do that between them. Each reads a code from the screen
of the other. Nothing goes over a network, and you don't type your words. This is what you do.

1. On the new device you choose "I've used an Allodial app before" and "In Drive on another device". It shows a code with 8 letters below it.
2. On the open one you press your picture at the top right and choose "Add a device". It asks for what opens Drive there, which is the password or the Allodial Key app. The
   desktop app with a keyring has neither, and neither has a phone. There it says that whoever has the device in front of them can add another. Then it reads the code and shows the letters that belong
   to it. You compare them with the ones on the new device and say if they are the same. If you say no, that is the end of it.
3. The open one shows a code too, with 8 other letters. The new one reads it, and you compare again. After that you choose a password there, if it is a
   browser, and Drive opens.

**The protocol.** `TH(tag, data)` is the tagged hash of BIP340, which is `SHA256(SHA256(tag) || SHA256(tag) || data)`. `||` puts bytes one after the other. A
point takes the 33 bytes of its compressed form, and numbers have their highest byte first.

- **The new device** makes a secret `t` and its point `T = t*G`, for this one time. It asks the random source for 32 bytes twice, `r1` and `r2`, checks
  them as it does for new words, and takes `t = TH("allodial-suite/v0/device-secret", r1 || r2)`.
- **The first code** has 34 bytes, the version `01` and then `T`.
- **The open device** refuses the code if its length or version is another one, or if `T` isn't a point on the curve. It makes `e` and `E = e*G` in the same way. It works out
  `S = SHA256(e*T)`, with `e*T` as a compressed point, and `k = TH("allodial-suite/v0/device", S || T || E)`.
- **The second code** has 154 to 192 bytes, the version `01`, then `E`, then what ChaCha20-Poly1305 gives under `k`, with a nonce of 12 zero bytes and no
  further data. Encrypted are the number of the key in 4 bytes, the key that Drive uses now in 32, what Drive has for sharing in 68, and the name of the
  open device in UTF-8. The 68 bytes are the generation in 4, and a private key and a chain code of 32 each. They are all zero if there is nothing for
  sharing. The name is cut to 38 bytes at most, and never inside a character. The last 16 bytes are the tag. With error correction at level L, 192 bytes
  just fit into a code of 49 by 49 cells.
- **The new device** works out the same `k` from `S = SHA256(t*E)` and opens it.
- **The letters** are the first 5 bytes of PBKDF2 with HMAC-SHA512 and 2^18 rounds, 5 bits to a letter, highest bits first, in the alphabet of Bitcoin's
  addresses, `qpzry9x8gf2tvdw0s3jn54khce6mua7l`. For the first code, the password is its 34 bytes and the salt is `allodial-suite/v0/device-code-1`. For the
  second, the password is `T` followed by all bytes of the second code, and the salt is `allodial-suite/v0/device-code-2`.

An example with every value is in `core/src/device.rs`. `core/tests/device.py` works it out again without the code of the suite.

The nonce can be zero because `k` is only used once. The second code only has the newest key, since the ones before it are at the host. It never has your
words, so the new device can't make the next key from it.

**When it is forgotten.** `e` is gone as soon as the second code is made, and `t` as soon as that code is opened. Both go when you leave the page or close
the box, and after 3 minutes. You have 10 minutes to think of a password. The open device answers a first code once, and remembers that as long as its
worker runs. Until you have said yes and Drive opens, the new device writes nothing down and sends nothing to the host.

**What it protects from.**

- **Somebody films both screens.** They have `T`, `E` and the encrypted key, and that doesn't open it without `t` or `e`. The letters don't help them either.
- **Somebody holds up a code of their own to the open device.** The letters then differ from those on your new device. To get the same ones they would have to try about 2^40
  key pairs, and each takes 2^18 rounds of PBKDF2. They could do that work ahead of time and keep a table for everybody, so it is a high cost and not an
  impossible one. They would also have to get their code in front of your camera, and see the second code within minutes.
- **Somebody holds up a code of their own to the new device.** It would open a Drive that they can read too. The letters of the second code depend on `T`, so nothing
  can be prepared for that before your new device shows its code.

**What it doesn't protect from.**

- A computer that somebody else controls while Drive is open there. They have the key in any case.
- A page or a program that only looks like Drive. If you add that as your new device, the letters are the same and it gets your key. Open Drive on the new device
  yourself.
- Saying yes without comparing.
- The random source of a device that is broken in a way that the checks don't notice.
- A curve that is broken one day. Somebody who kept a film of both screens could open it then.

The key is then in two places, and each is as safe as the device it is on. If you lose one of them, that is the same as a stolen computer. Move to a new key, as section 9 has
it. The device that was added this way needs the new key as well, from the app or from your words.

**What comes with it.** The new device has the key and not the files. It shows them if it can reach the same host. On another computer you give it the code of
your server first, which section 12 is about. Without a server, and on a phone, you have the same key and a separate Drive, and it says so. A device that has a Drive already can't sign in to another one,
since nothing is there yet that would bring two together.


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
notice, lock the computer out and go back to how things were before. The host doesn't trust its clock with this. It looks about once an hour, and however
far the clock has moved since the last look, one day at most counts. A clock that jumps ahead can't end the 30 days early, and on a computer that was off for a while they last longer.

If you change your mind, you can undo it right away, or go back in time to before you removed it. After 30 days it is gone, and your seed doesn't
bring it back either. The same goes for old versions that Drive removes by itself, so going back in time can reach a little further than the history does. A computer that is still set to put back something the host has already deleted marks it as gone again.

What a document saves while you write would take a lot of room if all of it stayed a month longer. So the program can tell the host, when it stores a piece, that
it probably isn't needed for long. The host deletes such a piece one day after it was let go and not 30. As soon as one of your computers says
that it stays, which happens ten minutes after you stop writing, it is a piece like all others, and nothing can turn it back. A thief could destroy the last few minutes of your
writing this way, and nothing before that.

What is in the folders of your computers isn't touched by any of this.


## 5. Reading what the others did

Each lane has a new name every day. The name is a hash of the key, the number of the computer and the date, so your computers can work out where to look
and nobody else can. A key has room for 64 computers at a time.

The first block of a lane also says what lets the lane go. That is the hash of a secret, and the secret is picked at random on the computer that writes
there. It never leaves that computer, not even sealed. Whoever shows it to the host can have the lane deleted. As with a piece it takes 30 days, and until
then the same secret takes it back. So a thief who has your key but not that computer can't delete what was said there. If the computer is lost, nobody
can. Nobody can begin a lane again after it was deleted.

Each later block has to bring the same hash. So once a computer has begun a lane, somebody who only has the key can't add anything to it. If they begin a
lane before the computer does, the host says that it belongs to somebody else, and the computer goes on under another number.

Drive doesn't ask for that yet. It is there now because a lane gets it with its first block or never.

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

The program sees that a file changed by its size and its times, and only then reads it. The clock of many file systems goes in steps of a few
milliseconds, and the one of FAT in steps of two seconds, so two changes in one step can get the same time. That's why a file that was just changed is
only read once that step is over, which takes 20 milliseconds, or two seconds on FAT. Any change after that has another time.

The program can be stopped at any moment. It writes down which files it is about to touch before it touches them. When it starts again it knows which
ones it can't be sure about, and it treats those as new files, so the worst that happens is a second copy.


## 7. Coming back from the seed

Once a month each computer leaves a backup at the host, with the list of all files and versions and how far it had read each lane. It only does
this once everything in the list has also been said in its lane.

A new computer needs your Allodial Key and the address of the host. It works out the names under which the backups would be, takes the newest from each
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
`allodial-drive new-key FOLDER TIME`. Your other computers need the new key too, and Drive asks for it when you open it there.

The first computer that moves says so under the old key, and writes down under the new one how far it had read each of the others. A computer that
follows later brings along what was done on it. What it heard from others after that point doesn't count, since it could be the thief. The exception is a
file that you had in the folder there already when it heard of it, as in two copies of one folder. A computer that
hasn't followed yet says so, and calls nothing safe. As soon as it knows, it keeps what you change on it to itself, since the thief could read it under
the old key. It is sent under the new one.

A thief who finds Drive open on the page doesn't find a later key in the memory of its engine either. If you type the words, the engine works out the later
keys for a moment and wipes them as soon as it has the one it uses. If a lock-out fails or you stop it halfway, they stay until it's done or Drive is
closed, and so does a later key that the Allodial Key app gave. The page can't wipe what the browser itself remembers of the words that you typed.
`web/tests/later-keys.mjs` searches that memory after Drive was opened and after each lock-out.

After that the thief hears nothing new and nobody listens to them. What they could read before, they can still read. So can they read what another of
your computers sends in the seconds before it hears of the new key.

It asks for your words, or for the key that the Allodial Key app has after you replaced the everyday key there. Either way the key in use has to come along, or Drive refuses the new one. The app gives the keys it gave before each time, so that
is nearly always so. If your other computers went on with a key from in between, Drive asks the app for those too. It can also be that another computer
isn't done yet, or that it has another key with the same number as one of yours. Drive says so, lets you look again, and only then asks for more keys.

**What Drive shares with changes too.** Sharing isn't built yet, but Drive keeps what it takes from the first day, since only the words lead to it. This is a
branch of keys with a generation of its own, in the same sealed note as the keys. The stolen computer has it as well, so it has to change with the key.
Its generation then becomes the number of the new key, and every computer with the words comes to the same one by itself. If you type the words, Drive
changes both at once. The Allodial Key app doesn't give this branch yet. Then Drive notes that the second step is still to be done, and does it when
you type the words the next time. Until then nothing may be shared with the old one. A Drive that was only ever opened with the app has no branch,
and it takes the words once.

It can stop at any point, because the connection goes or the computer does. Until everything is written down the old key opens Drive, and after that the new
one does. The tests stop it after each single step.

**Don't put it off.** If you replaced a seed, your signing device can't make the old key any more. Allodial Key on a computer where you used Drive before
still has it, and Drive needs it one last time to go on with the new one. If no computer has it, Drive can't go on under the new key, and you have to
download your files while it is still open somewhere.


## 10. In a browser

The page is a computer without a folder. The same Rust code runs in it, compiled to WebAssembly. A file is sealed in the browser before it is
sent, and it is only fetched when you open it or when its small picture is in sight and the list has slowed down. Nothing is fetched for files that only fly
past.

One worker does this for all the windows of a browser. It is the only part that can connect to anything, and only to the host the page came
from. The page itself can't connect at all.

The worker also makes the small pictures, so the page goes on moving while a large photo is read. Six are made at a time, those on the screen
first, and the last 1,000 are kept. They stay in memory and are never stored.

The worker keeps its notes in the storage of the browser. They are sealed, and nothing is said in the lane before it is written down there. If
the browser is closed in the middle, it goes on where it was. A file that was still being sent has to be added again, and the page
warns you when you close it too early.

What you write in a program or a text is saved after a few seconds. A file with many pictures is saved less often, after two minutes at most, since each save stores
all of it. The bar above it says whether everything is saved. If something isn't after 5 seconds, a draft of it is kept in the storage of the browser every 3 seconds, sealed like
the notes. It is cut into pieces and only new pieces are written, so a letter more in a large file writes little. The draft goes when the file is saved. If
the browser or the computer stops before that, Drive makes a version out of the draft the next time you open it in that browser, and what other computers wrote in between is
merged with it as always. After a power cut some more seconds can be missing, since the page doesn't wait until the disk has written a draft.

A browser may forget its storage. Then the page reads everything from the host again, and the next change you make in it takes a new number. A private window or
Tor Browser does that each time. Nobody runs out of numbers that way, as those of browsers that are gone go to others. The page only takes
one with its first change, so looking at your files uses up none.

You can go back in time on the page, for one file or for everything. If a text is open while somebody changes it on another computer, the new text
shows. If you were typing, both versions are kept and the page asks you which one you want. In documents and spreadsheets, both edits just show up.

Search goes by the names of your files, and by what is in texts, documents, spreadsheets, PDFs, and Word and Excel files. All of it happens in the browser. The host only sees that the page gets many files at
once. A folder is downloaded as one zip file, which the browser puts together.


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
- When each computer is on. A phone only connects while Drive is open on it, so there it learns when you use Drive.
- Not which programs you use. A browser gets the parts of all of them, each time it opens the page and always in the same order, before there is
  anything to open. What you open while they come doesn't change what is asked for or the order. It only waits until its parts are there. A program can ask for a
  thing of its own when it opens, such as its worker or a font, and the host sees that at any time. The desktop app and the phone have the programs with them.
- Which lanes and pieces belong to one person, since they are asked for over one connection. Your computers are also connected with each other this way.
- Where you are, by your internet address, if the server is somewhere else. Tor isn't in it yet.
- How many keys have a place there, and which pieces and lanes belong to which of them.

A host that is dishonest can refuse to give things back, or act as if the newest blocks don't exist. It can't make up a file or change one.


## 12. A server of your own

Without a server, your files are only on the computer in front of you. A server keeps them a second time, and every computer that can reach it
has the same files. You run one with a single command.

    allodial-drive serve FOLDER ADDRESS

`FOLDER` is where everything goes, and `ADDRESS` is what your other computers find this one under, like `192.168.1.20` at home or `home.example`. It
listens at port 7390 unless the address says another one. When it is new it prints a code, as text and as a picture for a camera. In Drive you go to Storage,
press "Save to a server" and give it that code. On a second computer you do that at the first start, and then you open Drive with the same key.

Drive connects first and shows you how many files would go there and how large they are. Nothing of them is sent before you say yes. What the server gets to
know by then is a number that stands for your key at that server alone, since Drive asks whether it has files for you already.

Group meetings need one more thing, and [Meetings](MEETINGS.md#2-running-a-server-for-meetings) says what it is.

**The code** begins with `allodrive1`. It holds the address, the public key of the server, a pass that opens the connection, and a word that works once. Your
connection goes through the tunnel that Messages uses too, so the server has to prove that it has the key in the code. If something else answers at that address,
Drive stops and never offers to go on anyway. If the server moves, you give Drive the new address, and it checks that it is still the same server.

**Places.** Each key has a place of its own on the server, and nobody can tell from one what is in another. Drive shows the server a secret with each
request. It is a hash of your key and of the number of the server, so one server can't use what you show it at another. That number comes from the public key in the code
and never from what a server says about itself. The word in the code opens a
place for the first key that brings it. After that the word is used up, and the key gets in by itself. So the code is worth something to somebody else only until
you have used it. For another person, or another key, this makes a new one, also while the server runs.

    allodial-drive place FOLDER           a place without a limit
    allodial-drive place FOLDER 200       one for 200 GB
    allodial-drive place FOLDER --void    makes every code useless that nobody has used yet

The last one is for a code that somebody else may have seen. Whoever has a place already keeps it. The word is random, and only the server that made it
has heard of it, so it opens nothing anywhere else.

Whoever has a place can see how full it is. If it has no limit, they also see how much room is left on the whole disk of the server. That tells them a
little about what everybody else there stores. With a limit they only see that much room if the disk has less left than the limit allows.

**How the files get there.** Drive copies every piece that the server doesn't have, old versions included. In the meantime everything goes on as before, on this
computer. You can stop it, or close Drive, and it goes on at the next start. When all pieces are there, the program writes down that the server is the one in use
from now on. That is a single step, so there is no moment with half of it.

After that each part of Drive that has notes of its own goes over by itself, the page as well as the folder. It reads the host on this computer to its end, brings
the pieces that were added meanwhile, reads what the server has under your key, joins the two, takes a free number there and says everything it knows. All of this
becomes one entry in its journal. If it stops before that entry is written, it begins again, and nothing there minds hearing the same thing twice. The keys from
before and what Drive keeps for sharing are in the notes on your computer, and they stay as they are.

This also works if both have files already, for example because you used the same key on two computers without a server. All files are there afterwards. If both have
changed the same one, you get both versions, as always. The one thing that can be wrong is the name of the computer beside an old version, since both had
a computer with the same number.

If the host on this computer is damaged, Drive brings what it still can. A file that is in your folder is sent from there, and stays in the folder until the server has
it. Drive tells you how many pieces it can't find. If one of your files isn't whole anywhere because of that, Drive names it and asks your other computers for
it. It doesn't say that everything is safe until one of them has sent the rest, or until you delete that file.

**What stays on this computer.** After files were moved from here, a copy of each piece stays, and what you add is kept here as well, so all of it opens without a
connection. A piece only counts as stored when the server has it. On a computer that joins later nothing is kept, unless you turn it on under
Storage. Then it copies everything.

You can remove the copies on this computer under Storage, and then your files only open with a connection to the server. That isn't offered while everything is to
be kept on this computer too, so you turn that off first. Drive doesn't take the server's word that it has a piece. It sends 32 random bytes, and the server answers
with a hash of those and of everything it has stored under that name. The program here works out the same from its own copy, and removes that copy only if both
agree. A piece that is damaged at the server, or on its way out there, stays here. Nothing is removed while something still waits to be sent or while files are
moving. What is in your Allodial Drive folder stays there in any case.

**Moving to another server** works the same way, and so does moving back to this computer. Drive copies every piece first, from the old server too if this
computer doesn't have it, and only then goes over. Before that it writes into the notes at the old server where your files are now. Your other
computers read this and show it, and each of them goes on using the old server until you press "Go along" there. A stolen computer could write the same thing, which is
why nobody goes along without being asked. Whoever does go along has to find something under your key on the new server, or stays where they are. The address
that is passed on has no word in it that could open a place.

What is on the old server isn't removed. It stays there, encrypted, until whoever runs the server removes it. The program keeps the address and the pass of the old
one until every part of Drive has read it to the end.

If you move back to this computer, the others aren't told to follow, since they can't reach it. They go on with the server, and what you change here doesn't get to
them any more. If you connect to the server again later, the two are joined.

**A plan.** Whoever runs a server can sell places on it. Then nobody hands out codes. Drive opens a page in your browser where you pay, notices the payment by itself, and
the place is there. You have no account, and there is nothing to keep. The program that sells is separate from the server.

You pay for a place, and the server must not learn who paid for which one. Drive makes a secret for each purchase from your key, and the page gets only that. The page hides a code in a point of the curve
that Bitcoin uses, and once you've paid, the shop signs the point without seeing the code. The shop puts the signatures for all customers into one list. Your server gets the list once a minute and gives all of it to
everybody who asks, so it doesn't learn which line you looked for. Drive finds your line, takes the hiding off again, and has a code that the shop can recognize as paid but not as yours. It also checks
that the signature was made with the same key as everybody else's, or the shop could tell customers apart by giving each a key of their own.

    secret = TH("allodial-suite/v0/plan", key || number of the server || number of the purchase), its first 16 bytes

What this doesn't hide is time. If you pay and your place opens a minute later, whoever has both the shop and the server can guess that the two belong together. The fewer people buy, the better that guess is.

A payment in bitcoin opens the place as soon as it's seen, for three days, and the whole time counts once it's in a block. You can buy up to 15 months ahead, and what you buy is added at the end. Storage shows the last day and how
full your place is. Drive reminds you 30 days, 7 days and 1 day before the end, with a line above your files that you can take away. If you like, it puts that day into your calendar, as one event that moves when you renew.

After the last day everything works as before for 14 more days. For another 90 days you can open, download and remove files and move them away, and new ones wait on your computer. After that the place is removed. The server counts those days itself, on seven
days in a row, so a clock that is wrong for a moment removes nothing. If you renew before that, all of it goes on.

A plan has 1 TB of downloads in a month. After that files come at 1 Mbit/s until the next month begins, and names and changes as fast as before. It never costs more than you paid.

To sell places on your own server, put a file `plans` into its folder. The shop has to be on the same computer.

    till http://127.0.0.1:7600      where the shop is
    word ...                        the word that both know, `redeem` in the shop's settings
    page https://pay.example.org    where customers find it
    gb 200                          how much each may store
    places 27                       how many places there can be

**If the server can't be reached,** you go on working. What you change waits on your computer and is sent later, and the line at the bottom says how much is
waiting. The same goes for a server that is full or that doesn't take anything new from you. Drive never calls something safe that is only on
your computer, unless there is no server at all. Then it says "Saved on this computer", or "Saved on this phone".

**If the server never comes back,** you can say so under Storage. Drive offers that only while the server doesn't answer, and asks it once more before it believes
you. It shows first which files aren't whole on this computer. After that it goes on with what is here, as if there had never been a server, and you can choose another one.
Lost are the pieces that only the server had, and what your other computers sent there that this one hadn't read. Those computers may still have it, and each of them has
to be told the same. If the server does come back one day, nothing connects to it by itself.

**When there is little room.** A place with a limit takes no more pieces once it is full. The server also keeps 5 percent of its disk free, and at most 1 GB. Names,
deletions and what your computers have to say still get through then, so you can always make room.

**After a computer was stolen** the owner changes the key, as section 9 says. The server takes the next key only if it was told about it before, by a hash that nothing but that key
fits, and nobody can change that hash afterwards. When the next key comes in, the one before can only read there and say what is left to say, for 30 days. After that it is out.

The hash has to be there before a thief can leave one of their own, and it takes your words to make it. The hash is another one for every server, so it can't be made ahead of
time for a server that Drive doesn't know yet. Drive leaves it whenever it has the words in hand: at the first start, when it changes the key, for the key after the new one,
and when your files move to a server. For that the page asks for your words once, before the first piece is sent, and wipes them from its engine right after. You can leave that
out. Then Storage says so, with a button for doing it later.

**If you only use the Allodial Key app,** this stays open. The app gives the key in use and earlier ones, and no key ahead of time. Drive doesn't ask for your words then, because
they belong in the app or on your signing device and nowhere else. What it means is that whoever steals a computer with your key can take your place on that server. You can
still lock that computer out, and move your files to another server.

The server tells only the key in use whether a hash is there, and only yes or no. A thief who left one makes that a yes too, so you'd notice it when you use your words: when you
lock a computer out, or when you press that button. You also notice it when their key comes in, because the server takes nothing from yours any more, and Drive says that your
files are under another key there.

**If a thief was first,** that server can't be taken back. "It was stolen" says so then and changes nothing yet. It names the files that are only on the server, before anything
starts. If you go on, Drive fetches those as long as the server still gives them out, stops using the server, keeps everything on this computer and changes the key here. It goes
past the key that is over only with the later key that you have just given, and never with one that it has stored. After that you can save your files to another server, or to the
same one with a new code. Your other computers go the same way.

**A second copy.** A computer at another company can keep a copy of everything that the server has. It fetches it once an hour, and what
disappears at the server stays there for 30 more days. It only ever reads, so whoever breaks into the server finds no way from there to the
copy. It gets what is there, encrypted as it is, and it can't read any of it either.

To set it up, run this on the server, and give the code that it prints to the other computer:

    allodial-drive copy-code FOLDER

On the other computer:

    allodial-drive copy COPY CODE

`COPY` is a folder for the copy. It goes on every hour until you stop it. With `--once` it makes one round and says by its status whether all
went well, which is for running it from a timer. Other people on a computer can see a command line, so you can put the code into a file
`code` in `COPY` that only you can read, and leave it out. A new `copy-code` makes the old one stop working at once.

At the end of each round it says in one line what came, what waits to be removed and what was damaged, and writes that into `last`. If much
is suddenly gone at the server, more than a tenth of all pieces, more than one place and a tenth of all places, or all places, it removes and
marks nothing and says so. If it is right, run it once with `--yes`. Each day it reads a thirtieth of its pieces again and fetches a damaged one
anew. A file that the server has only a part of any more is kept beside the new one as `FILE.before`. The 30 days are counted while it runs, at
most one a day, so a clock that jumps removes nothing early.

`allodial-drive state FOLDER` on the server says how much of the disk is free, how many places there are, when the second copy was last there and
what is damaged. It ends with an error if somebody has to do something, so a timer can send you a message then. When more than 80 percent of the
disk is in use, a server that sells plans tells its shop that all places are taken.

To put a server back, make a new folder, copy `places` and `was` from the copy into it, add `door` and `address`, and start `serve` there.
`address` is one line with what your computers find the server under, like `home.example:7390`. `door` is the key of the server, and the copy
never gets it. Keep a copy of it somewhere safe. Without it nobody could connect any more, and whoever has it can pose as your server.
What changed in the last hour before the server was lost may not be in the copy.


## 13. What is missing

- **A browser** can't use a server for files without a program on the same computer.
- **A server at home** can be reached from outside only if you open a port in your router. Drive doesn't do that for you.
- **The Allodial Key app has no release yet.** Until it has one, make your key in Drive. The program for the terminal only has the public test words.
- **Drive notices a replaced key only when it asks the app.** In a browser that is at the next start. The desktop app with a keyring doesn't ask by itself.
- **An Allodial Key app that is too old** shows its own error, and Drive goes on waiting.
- **A device that you added with a code** doesn't get the next key from the one that added it. It needs the app or your words for that. The version byte
  leaves room for another way, and for the address of a host.
- **The lanes are never cleaned up.** The host could delete one, and Drive doesn't ask for it yet. That is mostly filler, about 9 MB a day for a computer
  that is always on. The program's own notes grow too.
- **If the only copy is damaged, it is gone.** An old version is only at the host. So is what a computer said shortly before it was stolen, if no
  other computer had heard it. If the host loses that, nobody can bring it back, and only some of it can be noticed.
- **In a browser, the page comes from the host.** That is fine while the host is your own computer. A dishonest one could send a page that steals your files. The desktop
  app has its page inside of it.
- If none of your computers is on for 30 days after a thief asked the host to delete something, it is deleted. What is in a folder on one of them is still there
  and is sent again.
- Only the page can remove something for good. There is no command for a folder yet.
- Search looks inside files made of text, and in no others yet. A browser has to get each of them from the host once for that, every time you open the page.
- A browser may put a large file that you opened on your disk for a while, without sealing it.
- Without a server, Drive sends a block every second and not every ten, so that you don't have to wait.
- A deleted file can come back when nobody wanted that. Two computers can each put the same two versions together, and that makes two new versions, even if they have the same
  contents. If one computer deletes the file before it has heard of the version the other one made, that version stays, as with any change the first one didn't
  know of. Nothing is lost, and the file can be deleted again.
- If the folder is on a disk of another computer whose clock is different, a file that is written twice within a few milliseconds with the same size can be missed until its
  next change. On FAT the same is true of a program that sets the old time again after it wrote.
- If the host's clock and yours are wrong together, by more than a few days, the program can't tell.
- Links, and the finer rights of files, aren't kept. Only whether a file is a program is.
- Everything has been tried on Linux only, and the page only in Brave, Firefox and the web view of GNOME.


## 14. How it is tested

`core/tests/storm.rs` is a simulator. It has up to five computers and one host, and somebody who writes, edits, renames and deletes files on
them. Programs are stopped in the middle of what they do, the network fails before or after the host did its part, the host throws away blocks it said it
had stored, computers are stolen, folders are copied and put back from old images, and months pass. The key is changed, folders are put back to how they
were, old versions are removed for good and brought back, others go by themselves after 30 days, clocks are wrong by days or by months, and the host loses or damages part of what it has. Every content is unique, so each
one can be followed. At the end these have to hold.

- What nobody replaced or deleted is in the folder, on every computer.
- What was once called safe can be brought back with the key and the host alone, unless nobody has wanted it for 30 days.
- All computers show the same folder, and so does a new one.
- A folder that is put back shows what it did then.

`core/tests/cases.rs` has one kind of trouble at a time. A thief deletes everything, the host loses or damages every piece, a folder can't be read, a
disk isn't there. `core/tests/review.rs` has the faults that a review of the first version found, one test for each, and it has grown since.

`core/tests/web.rs` has two browsers and a folder that change the same files in random ways. All of them have to show the same in the end, and what the page
says about each file has to agree with the folder. One computer after the other
comes and goes in there too, with few numbers for all of them.

`web/tests` runs the real page in a browser without a window, against a real host. It adds, edits, renames, moves and deletes, goes back in time,
locks out a stolen computer, makes a key and opens it with a password, opens Drive with an answer as Allodial Key gives it, goes on with later, earlier and missing keys, gets forged answers and one with 300 keys, looks for the key in the files of the browser, searches, downloads a folder, edits one file in two browsers, writes in a document and a spreadsheet in both at once, takes the host away in the middle, kills the browser while it writes, and sends 1,500 files and one of 200 MB.

`desktop/try.py` uses the desktop app on a screen that nobody sees, with a folder beside it and a keyring of its own, and without one. With the folder of
Allodial Key's repository in `ALLODIAL_KEY`, it and `web/tests` also open Drive with the real app.

For signing in with another device, `core/src/device.rs` tries every value of every byte in both codes, codes that are cut or too long, a point that isn't on
the curve, and a code for somebody else. `web/tests/device.mjs` and the three beside it paint what one browser shows in front of the camera of another, where it is
filmed and read as always. They also read the codes from pictures of the whole screen, light and dark. They say no on each side, close it in the middle, let the time run out, and then look for the secrets in the memory of the engine, in the notes and in what the page was told. One of them has the page as a phone shows it. No real camera
and no real phone is used there. `web/tests/sharing.mjs` locks a computer out with the words and with the app, finishes the second step, and looks for later
keys in the memory of the engine.

Going to a server is tested in three places. `core/tests/move.rs` has folders and browsers at two hosts that know nothing of each other, with the same numbers in use at
both. They go over and back while files are written, renamed and deleted and the network fails. They are stopped at every step, and in one test the first host is gone for good. Two
more tests stop a page at each step while it goes over, and while its key is replaced at a server that has places. After that they look at what the notes have. `host/tests` kills a
server while it writes, fills up a real disk, and tries what one key can do in the place of another. `drive/tests/storage.rs` and `web/tests/server.mjs` run the finished program with
two computers and a server between them, and kill the server while files are on their way. `web/tests/server-on.mjs` moves the files to a second server and back, with a computer that
goes along later. `phone/try-server.mjs` does it with the app for phones.

No power cut has been tried on a real disk, nor very large folders.

    cargo test                                                     # about two minutes
    python3 core/tests/device.py                                   # the example for signing in, worked out a second time
    STORM_FROM=1000 STORM_RUNS=50 cargo test --test storm          # other seeds
    node web/tests/run.mjs                                         # the page. It needs Brave, Chromium or Chrome


## 15. Trying it

    rustup target add wasm32-unknown-unknown wasm32-wasip1
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391 in a browser. `web/build.sh` makes the parts that run in there, and it needs a clang that knows WebAssembly.

You also get two folders, `laptop` and `desktop`, and a host in a third. Put files in one and they appear in the other and on the page. The `host` folder is all that
a host would have. Stop it whenever you like, delete the `laptop` folder, and start it again.

    cargo run -p allodial-drive -- history ~/allodial-demo/laptop/letter.txt
    cargo run -p allodial-drive -- restore ~/allodial-demo/laptop/letter.txt 1
    cargo run -p allodial-drive -- rewind ~/allodial-demo/laptop 10m

If you only want the page, use `web` in place of `demo`.

It is a first version. Don't put anything in it that matters to you.
