# Design

This is what the programs are meant to do and why. Much of it isn't built. [Storage](STORAGE.md) describes what is.


## 1. The parts

The programs are separate and share one base. The base has the key, the encryption, the syncing and the way back from the key.
Allodial Drive uses it for files, and Allodial Docs, Sheets, Slides, Forms, Notes, Photos, PDF, Mail, Calendar and Contacts open inside Drive. Each program can also be used alone, so Docs can save to
an ordinary folder. [Programs](PROGRAMS.md) says how one fits in.

The first version is for one person with several computers. Sharing with others comes later, and [Sharing](SHARING.md) has the plan for it.

The web page and the desktop app matter equally. They show the same screens, and those are made for what a browser can do. The desktop app adds
a real folder that is kept the same on every computer.


## 2. The key

Allodial Key opens everything, and nothing else does. There are no accounts. Somebody new makes an Allodial Key on the way in, with 12 words on paper and a
password, and needs no other program for it. Whoever has the Allodial Key app or a signing device uses that. A key that began on a computer has been on that
computer, and typing its words into a signing device later doesn't change that. A key that is made on the signing device never was. A new phone or computer
can also get the key from one where Drive is open, by a code that each reads from the screen of the other. [WELCOME.md](WELCOME.md) has the pages of the
first start and the reasons for them.

The page comes from a program on your own computer, so nobody else decides what it does with your key.


## 3. Allodial Drive

The first thing it has to do is not lose a file.

1. Nothing is overwritten silently. If the same file changes on two computers, both versions are kept. Deleted files and old versions can be brought back.
2. You can see what is happening. A file is stored, on its way or stuck, and it says why.
3. It works in a browser and as a normal folder. On the web a file is fetched when you open it. The desktop app keeps a full copy and is meant for about 10 GB to
   begin with.
4. Search runs on your own computer. Names come first, and what is inside the files after that.
5. You can move to another server. A server can stop storing your files, but it can't take the key or the copies you have.
6. Files stay ordinary files, and all of them can be taken out at once.
7. You see what takes the space, and deleting frees it when the app says it will.
8. Your Allodial Key is the only way back. If you lose its seed, nobody can reset it.


You are at the top on the right, with a drawing and a string of 32 letters made from your key. If you like, you give yourself a name and a picture instead. They are in a file in Drive,
`Profile.alprofile`, encrypted like everything else, together with the programs you have put first. The string is made from the hash of a key of this Drive, so it
says nothing about the key itself, and it isn't an address yet. Nobody can reach you with it.


## 4. Allodial Docs

These are the targets, and [Docs](DOCS.md) says what is built. The parts about other people wait for sharing, but the format has room for them from the
start, because edits made on two computers have to merge anyway.

1. Your own typing shows within one refresh of the screen. Other people's edits take at most 100 ms on top of the connection.
2. A crash costs at most one second of typing. Inside Drive it is three seconds now, and more for a document of several hundred kilobytes. Two people can work offline for a week and merge their edits.
3. A document of 300 pages opens in under a second.
4. It has headings, text styles, lists, links, images, simple tables, find and replace, comments, suggested edits, version history, and real pages with page
   breaks, page numbers and footnotes. Undo only undoes your own changes.
5. The editor can't connect to anything, so there is no tracking, no web font and no online spellcheck.
6. Sharing is by the document, to view or to edit. Someone who is removed stops seeing new changes. What they have already seen can't be taken back.
7. It works with no server at all, the format is documented, and it exports to Word, PDF and Markdown.

Your own typing is never animated or delayed. Other people's typing is played out evenly, and the text you are reading stays where it is when somebody adds a
paragraph above it. Menus take about 150 ms, an animation can always be interrupted, and the system's setting for reduced motion is followed.

Matching Word's page layout exactly is left for later.


## 5. How it is built

The engine is written in Rust and does the encryption and the syncing. Everybody's computer has to reach the same result from the same changes, so there is
one engine and not one for each system. Docs and Sheets merge edits themselves, in plain scripts that give the same bytes everywhere. WebAssembly also brings libsecp256k1 to the browser, which has no secp256k1 of its own.

What you see and type into is ordinary HTML, because the browser already does phone keyboards, Chinese and Japanese input, copy and paste, and screen
readers.

A document is one file, and it is stored whole each time. Storing only the paragraphs that changed would take less space and is left for later. Office files
are read and written by our own code. The original is always kept, because formatting can be lost.

The cryptography is only what Bitcoin uses, with three exceptions. One is Tor, and what depends on it is in section 7. Another is the
connection of Mail to a mail provider, since providers only speak TLS. The third is old PDF files with a password, which PDF can open. It never locks
anything with that.


## 6. Privacy

The server should know that somebody is storing some blocks. It should not learn who, how many documents there are, or who works with whom.

- There are no accounts. The key opens everything on your own machine.
- Contents, names and folders are encrypted, and everything is stored under names made from the key that look random.
- While the app runs it sends a block of 1 KB every ten seconds, whether or not anything changed. Small changes ride inside. That is about 9 MB a day.
- The right to store would be a blinded token. A server hands them out in whatever way it likes and can't tell later which one it gave to whom. Cashu does this on
  secp256k1. It isn't built.
- Each version names the one before it, and everything is sealed under keys the server doesn't have. It can hold something back but it can't change it.

These are left for later, and the design has room for them.

- The blocks could be split over several servers so that any 3 of 5 bring everything back. That takes more storage.
- The app could ask two servers for different random mixes of blocks and combine the answers, so that neither knows what was fetched. It fails if the two
  work together.
- A document could have a random key that isn't from the seed. Erasing the key would destroy the document for good, and so would losing it.
- A second space could sit behind a passphrase, as in Bitcoin wallets, with nothing at the server that shows it exists.


## 7. Where the program comes from

If you open the page from the server, a dishonest server can send you a page that steals your files. That doesn't matter while the server is your own computer. For
anybody else's server the page has to come from somewhere else, such as an installed app or a browser extension that carries it. Then the server only
gets sealed blocks.

An app also has to be checkable. Anyone should be able to build it and get the same bytes, and several keys should sign each release. That has to be there before
other people rely on it.

The app is meant to carry Tor and use it unless you choose otherwise. A normal browser can't start Tor, and it works anyway. The server then sees your internet address
and when you connect, and still nothing of what is in your files. The app would encrypt its connection once more inside Tor with Bitcoin's own cryptography, so if
Tor's were broken an attacker could learn where you are and which server you use, but not which blocks you asked for.


## 8. What it doesn't stop

Malware on your computer can read what you open there. A person you share with can pass on what you gave them. Somebody who watches the whole network can match
times. On a server with only a few people there is no crowd to hide in.

The steady blocks stop when the app does, so the server can see when it is running.

If you lose your seed and all of your computers, the files are gone. A server can't search your files for you either.


## 9. Open questions

- The server can't tell an empty block from a real one, so it stores both. That is about 3 GB a year for a computer that is always on. Old blocks have to be cleared out
  without showing which ones were empty, and without losing a version that somebody may want back.
- The server can connect what one person stores, because it is asked for over one connection.
- The pieces of a large file arrive together, so its size can be guessed.
- Sharing on secp256k1 wouldn't survive a quantum computer. Your own files are only under symmetric keys, so they should.
