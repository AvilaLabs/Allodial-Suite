# Allodial Suite

Allodial Suite keeps your files on a server that can't read them. Your computer encrypts each file,
its name and its folder before anything is sent. You open it with your
[Allodial Key](https://github.com/AvilaLabs/Allodial-Key), so there are no accounts or passwords.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/drive-dark.png">
  <img src="docs/drive-light.png" alt="Allodial Drive with folders, pictures and documents">
</picture>

Allodial Drive is the first program. It works in your browser, or as a folder that stays the same on
all of your computers. Old versions and deleted files can be brought back. If you change a file on
two computers at once, it keeps both.

**Don't use it for your own files yet.** It's new and nobody outside the project has reviewed it. It
isn't connected to the Allodial Key app yet and uses a test key that everybody knows. The server has
to be on the same computer.


## Trying it

You need Linux, Rust, and clang with llvm-ar.

    rustup target add wasm32-unknown-unknown
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391. The `laptop` and `desktop` folders in `~/allodial-demo` stand for two
computers, and `host` has everything the server gets to see.


## What's missing

- Opening it with your own Allodial Key
- A server on another computer
- Searching inside anything but text files
- Cleaning up what your computers told each other long ago

The desktop app is next, then Allodial Docs, then sharing with other people.


## More to read

- [Storage](docs/STORAGE.md), how it works and what the server still learns
- [Design](docs/DESIGN.md), what each program should do
- [Sharing](docs/SHARING.md), the plan for more than one person
- [Security](SECURITY.md), how to report a weakness


## License

[AGPL v3 or later](LICENSE). The Inter font is under the [SIL Open Font License](web/font/inter-LICENSE.txt).
