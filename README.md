# Allodial Suite

Allodial Suite is a set of programs for your files, documents, photos and mail, kept on a server that can't read them. It's meant to
replace the kind of suite you get from Google or Microsoft, and you open all of it with one [Allodial Key](https://github.com/AvilaLabs/Allodial-Key).

When you keep your files with one of those companies, the account belongs to them. They can read most of what's in it, and they can
close it. Here your computer encrypts each file before it's sent, together with its name and its folder. The server stores the pieces
and gives them back. It never has the key.

There's no account to make either, and no password that a server could check or reset. You have 12 words, and those words are your key.
Nobody can shut you out, and nobody can help you if you lose them.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/key-still.png">
  <img src="docs/key.webp" alt="A shop, a bank, a school and five other kinds of websites around the Allodial apps. Their logins turn into a key, one after the other">
</picture>

The key isn't only for this suite. Any website could accept it in place of an email address, without asking us. We know of none that
does yet, and that's a reason for the suite. It gives you somewhere to use your key today.

> [!WARNING]
> The suite is new, and nobody outside the project has reviewed it. Don't keep your only copy of anything in it. So far
> you run the server yourself.


## The programs

Drive is where everything is kept, and most of the other programs open inside it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/drive-dark.png">
  <img src="docs/drive-light.png" alt="Allodial Drive with folders, pictures and documents">
</picture>

| Program | What you can do with it | What to know |
|---|---|---|
| **Drive** | Keep files, and get old versions and deleted files back for 30 days or longer | If you change a file on two computers at once, it keeps both |
| **[Docs](docs/DOCS.md)** and **[Sheets](docs/SHEETS.md)** | Write in the same document on two computers at once | They open and save Word and Excel files, but not everything in them comes along |
| **[Slides](docs/SLIDES.md)** | Make presentations and show them, with your notes in a second window | The same goes for PowerPoint files |
| **[Forms](docs/FORMS.md)** | Make forms and surveys, and collect the answers | You send a form as a file. The answers that come back aren't encrypted on the way |
| **[Notes](docs/NOTES.md)** | Keep notes, checklists and drawings on a board | It takes in your notes from Google Keep. Reminders only show while it's open |
| **[Photos](docs/PHOTOS.md)** | See your pictures by date, search them and edit them | It takes in what Google Photos gives you. There's no backup from a phone yet |
| **[PDF](docs/PDF.md)** | Fill in forms, write on pages, and black out words for good | It doesn't sign files |
| **[Mail](docs/MAIL.md)** | Read and write the email you already have | Your provider still sees it. It hasn't been tried with a real account yet |
| **[Calendar](docs/CALENDAR.md)** | Plan days, and type events in plain English | It reminds you only while it's open |
| **[Meetings](docs/MEETINGS.md)** | Meet up to ten people, who need nothing but a link and a browser | It needs a server with a name and a certificate. The phone and desktop apps can't open it yet |
| **[Contacts](docs/CONTACTS.md)** | Keep your address book | It reads and writes the files of other address books, but doesn't sync with them |
| **[Messages](docs/MESSAGES.md)** | Write to friends and call them, in an Android app of its own | It's [there to try out](messages/README.md) and uses test words, so write nothing private in it |


## What the server still learns

It can't see what's in your files, what they're called or how many there are. It does learn roughly how much you store, when you save
something and when each of your computers is on. [Storage](docs/STORAGE.md) has the whole list and explains how it works.

If you open Drive in a browser, the page itself comes from the server. That's fine while the server is your own computer. A dishonest
server could send you a page that steals your files, so the desktop app has its page built in.


## Trying it

You need Linux, Rust, and clang with llvm-ar.

    rustup target add wasm32-unknown-unknown wasm32-wasip1
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391. In `~/allodial-demo` the folders `laptop` and `desktop` stand for two computers, and `host` has
everything that the server gets to see. The demo uses test words that everybody knows. To use a key of your own, run `web` in place of
`demo`, with another folder. If you don't have a key yet, Drive makes one with you.

For the desktop app you also need the developer packages of GTK 3 and WebKitGTK 4.1, which Debian and Ubuntu call `libgtk-3-dev` and
`libwebkit2gtk-4.1-dev`. This builds it and puts it with your other apps.

    desktop/linux/install.sh

To have the same files on two computers, run a server on one that is always on. It prints a code, and Drive asks for that under Storage.
[Storage](docs/STORAGE.md#12-a-server-of-your-own) says how it works.

    cargo run --release -p allodial-drive -- serve ~/allodial-server 192.168.1.20

There's an early [app for Android](docs/PHONE.md) too. It keeps its files on the phone, or on your server.


## What's missing

- A server that we run, for those who don't want one of their own
- Sharing with other people. [Sharing](docs/SHARING.md) has the plan
- The desktop app for macOS and Windows
- Searching inside pictures and scanned pages
- A release of the Allodial Key app, which you need for a signing device

If you find a weakness, [Security](SECURITY.md) says how to report it privately.


## License

[AGPL v3 or later](LICENSE). The Inter font is under the [SIL Open Font License](web/font/inter-LICENSE.txt), and the words for the
games come from [SCOWL and ENABLE](messages/words/LICENSE.txt).
