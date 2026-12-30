# Allodial Suite

Allodial Suite keeps your files on a server that can't read them. Your computer encrypts each file,
its name and its folder before anything is sent. You open it with your
[Allodial Key](https://github.com/AvilaLabs/Allodial-Key), so there are no accounts or passwords.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/key-still.png">
  <img src="docs/key.webp" alt="A shop, a bank, a school and five other kinds of websites around the Allodial apps. Their logins turn into a key, one after the other">
</picture>

One key opens every program here. Any website could accept it too, without asking us, but we know of none that does yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/drive-dark.png">
  <img src="docs/drive-light.png" alt="Allodial Drive with folders, pictures and documents">
</picture>

Allodial Drive keeps your files. It works in your browser and as an app for Linux, which can also keep a
folder on your computer the same. Old versions and deleted files can be brought back for 30 days,
or longer if you like. If you change a file on two computers at once, it keeps both.

Allodial Docs and Allodial Sheets open inside Drive. You can write in the same document on two computers
at once, and both end with the same text. They open and save Word and Excel files too, though not
everything in those comes along.

Allodial Slides makes presentations and shows them, with your notes in a second window. It opens and saves
PowerPoint files, though not everything in those comes along.

Allodial Forms makes forms and surveys. People fill them in on your computer, or you send the form as a file
and they send their answers back. Those answers aren't encrypted on the way. There is no link to a form yet.

Allodial Notes is a board for notes, checklists, pictures and drawings. It can take in your notes from Google
Keep. Reminders only show while the board is open.

Allodial Photos shows the pictures in your Drive by date, with albums, search and editing. It takes in the zips that Google Photos
gives you, with their dates and captions. It has no backup from a phone yet.

Allodial PDF opens PDF files. You can fill in forms, write on pages, put pages in another order, and black out words so that they are
really gone from the file. Files with a password open too, but if you change one, the new version is saved without the
password. It doesn't sign files.

Allodial Mail reads and writes the email you already have, from Gmail, iCloud, Yahoo or another provider with IMAP. Your computer
talks to the provider itself. The provider still sees your mail, but what Drive keeps of it is encrypted. So far it has only been
tried with a stand-in for those providers, never with a real account. Outlook.com doesn't work yet.

Allodial Calendar has a day, a week, a month and a list, understands events typed in plain English, and reads and writes the
.ics files of Google, Apple and Outlook. It reminds you only while it is open. You also find it as a tab
in Mail, where an invitation goes into it when you say yes.

Allodial Contacts is an address book. It reads and writes the contact files of Google, Apple, Outlook and
Android phones, but it doesn't sync with any of them.

Allodial Messages is a messenger for Android. For now it is only there to try out, with test words that
everybody knows, so write nothing private in it. [How to try it](messages/README.md) is next to its code.

**Don't keep your only copy of anything in it yet.** It's new and nobody outside the project has
reviewed it. The server has to be on the same computer. The Allodial Key app has no release yet, but you don't
need it. Drive makes an Allodial Key with you when you begin.


## Trying it

You need Linux, Rust, and clang with llvm-ar.

    rustup target add wasm32-unknown-unknown wasm32-wasip1
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391. The `laptop` and `desktop` folders in `~/allodial-demo` stand for two
computers, and `host` has everything the server gets to see. The demo uses test words that everybody
knows. To open it with your own Allodial Key, run `web` instead of `demo`, with another folder.

The app needs the GTK 3 and WebKitGTK 4.1 packages for developers, which are called `libgtk-3-dev` and
`libwebkit2gtk-4.1-dev` on Debian and Ubuntu. This builds it and puts it with your other apps:

    desktop/linux/install.sh

There is an early app for Android too, and [Phone](docs/PHONE.md) says how to build it. Its files stay on the phone for now.


## What's missing

- A release of the Allodial Key app
- Your own key for the folder program in the terminal, which only has the test words
- A server on another computer
- Searching inside pictures and scanned pages
- Cleaning up what your computers told each other long ago
- The app on macOS and Windows

Sharing with other people comes after that.


## More to read

- [Storage](docs/STORAGE.md), how it works and what the server still learns
- [Docs](docs/DOCS.md), [Sheets](docs/SHEETS.md), [Slides](docs/SLIDES.md), [Forms](docs/FORMS.md), [Notes](docs/NOTES.md), [Photos](docs/PHOTOS.md), [PDF](docs/PDF.md), [Mail](docs/MAIL.md), [Calendar](docs/CALENDAR.md) and [Contacts](docs/CONTACTS.md), their files and what they can't do yet
- [Messages](docs/MESSAGES.md), how it works and what it doesn't stop
- [Design](docs/DESIGN.md), what each program should do
- [Sharing](docs/SHARING.md), the plan for more than one person
- [Security](SECURITY.md), how to report a weakness


## License

[AGPL v3 or later](LICENSE). The Inter font is under the [SIL Open Font License](web/font/inter-LICENSE.txt), and the words for the
games come from [SCOWL and ENABLE](messages/words/LICENSE.txt).
