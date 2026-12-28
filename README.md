# Allodial Suite

Allodial Suite keeps your files on a server that can't read them. Your computer encrypts each file,
its name and its folder before anything is sent. You open it with your
[Allodial Key](https://github.com/AvilaLabs/Allodial-Key), so there are no accounts or passwords.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/drive-dark.png">
  <img src="docs/drive-light.png" alt="Allodial Drive with folders, pictures and documents">
</picture>

Allodial Drive keeps your files. It works in your browser and as an app for Linux, which can also keep a
folder on your computer the same. Old versions and deleted files can be brought back. If you change a
file on two computers at once, it keeps both.

Allodial Docs and Allodial Sheets open inside Drive. You can write in the same document on two computers
at once, and both end with the same text. They open and save Word and Excel files too, though not
everything in those comes along.

Allodial Messages is a messenger for Android. For now it is only there to try out, with test words that
everybody knows, so write nothing private in it. [How to try it](messages/README.md) is next to its code.

**Don't keep your only copy of anything in it yet.** It's new and nobody outside the project has
reviewed it. The server has to be on the same computer. Until the Allodial Key app has the part that
lets Drive in, you open it with 12 words that Drive makes for you.


## Trying it

You need Linux, Rust, and clang with llvm-ar.

    rustup target add wasm32-unknown-unknown
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391. The `laptop` and `desktop` folders in `~/allodial-demo` stand for two
computers, and `host` has everything the server gets to see. The demo uses test words that everybody
knows. To begin with words of your own, run `web` instead of `demo`, with another folder.

The app needs the GTK 3 and WebKitGTK 4.1 packages for developers, which are called `libgtk-3-dev` and
`libwebkit2gtk-4.1-dev` on Debian and Ubuntu. This builds it and puts it with your other apps:

    desktop/linux/install.sh


## What's missing

- The Allodial Key app's side of opening Drive with it
- Your own words for the folder program, which only has the test words
- A server on another computer
- Searching inside PDFs and pictures
- Thinning out old versions. A document is stored whole each time it is saved
- Cleaning up what your computers told each other long ago
- The app on macOS and Windows

Sharing with other people comes after that.


## More to read

- [Storage](docs/STORAGE.md), how it works and what the server still learns
- [Docs](docs/DOCS.md) and [Sheets](docs/SHEETS.md), their files and what they can't do yet
- [Messages](docs/MESSAGES.md), how it works and what it doesn't stop
- [Design](docs/DESIGN.md), what each program should do
- [Sharing](docs/SHARING.md), the plan for more than one person
- [Security](SECURITY.md), how to report a weakness


## License

[AGPL v3 or later](LICENSE). The Inter font is under the [SIL Open Font License](web/font/inter-LICENSE.txt).
