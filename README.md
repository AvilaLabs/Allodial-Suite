# Allodial Suite

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/drive-dark.png">
  <img src="docs/drive-light.png" alt="Allodial Drive with folders, pictures and documents">
</picture>

When you keep your files with an online service, the company that stores them can usually read them
too. The files are encrypted on its disks, but the company has the keys. Somebody who breaks in, or
who can make the company hand your files over, can read them as well.

Allodial Suite keeps your files on a server that can't read them. Your computer encrypts each file
before it's sent, along with its name and the folder it's in. The server gets sealed blocks under
names that look random, and gives them back when your computer asks for them.

The key comes from a seed, which you write down as 12 or 24 words, the same way
[Allodial Key](https://github.com/AvilaLabs/Allodial-Key) does it. The server has no accounts and no
passwords. If you lose all of your computers, the words and the server are enough to get everything
back. Nobody can reset the words for you, so you have to keep them somewhere safe.

There is one program so far, Allodial Drive, which keeps your files. Allodial Docs comes after it and
will open inside it.

The software is new and nobody outside the project has reviewed it. For now it only uses test words
that everybody knows, and it only talks to a server on the same computer. Anybody could open what you
put in it, so don't use it for your own files yet.


## Allodial Drive

You can use it as a page in your browser, or as a program that keeps a folder on your computer the
same as the ones on your other computers. Both show the same files.

Every version of a file is kept. If you delete something or write over it, you can go back to how
that file was, or to how everything was at some moment.

Say you change a letter on your laptop while it's offline, and then change the same letter on your
desktop. Neither computer knew about the other, so Drive keeps both and asks you which one you want.

Each file shows whether it's safely stored, on its way or stuck. If it's stuck it says why.


## How it works

A file is cut into pieces of 64 KB or 1 MB, and each piece is encrypted before it's sent. Your
computers tell each other about new files, names and deletions in blocks of 1 KB, which go through
the server too. They are sent on a steady beat whether or not anything changed, so the server can't
tell from them when you renamed or deleted something.

The server still learns some things. It sees how much you store, when you save or open a file and
about how large it is, and when your computers are on. [Storage](docs/STORAGE.md) has the full list.

The storage is written in Rust. The browser runs the same code, compiled to WebAssembly. The
cryptography is only what Bitcoin uses, which is secp256k1, SHA-256, HMAC-SHA512, PBKDF2 and
ChaCha20-Poly1305.


## Trying it

You need Rust, and a clang that can build WebAssembly together with llvm-ar. The one in the Android
NDK works too.

    rustup target add wasm32-unknown-unknown
    web/build.sh
    cargo run -p allodial-drive -- demo ~/allodial-demo

Then open http://127.0.0.1:7391 in your browser. You also get two folders in `~/allodial-demo`, named
`laptop` and `desktop`, that stand for two computers. A file you put in one of them shows up in the
other and on the page. The `host` folder next to them has everything the server gets to see.

If you only want to look around, open `web/index.html` as a file. It shows made-up files and stores
nothing.


## Status

It works on Linux, and the page has been tried in Brave and Firefox. Other systems haven't been
tried.

You can't remove a file for good yet, so everything you add stays on the server. The page can't
download a whole folder or search inside files. There's no way yet to use your own words, or a server
on another computer.

The desktop app is next, with the same screens as the page. After that come Allodial Docs, sharing
with other people, and later sheets and slides.


## More to read

- [Storage](docs/STORAGE.md) has how files are kept, what the server learns, and what is missing
- [Design](docs/DESIGN.md) has what each program should do, and the reasons
- [Sharing](docs/SHARING.md) has the plan for more than one person, which isn't built
- [Security](SECURITY.md) has how to report a weakness


## License

GNU Affero General Public License, version 3 or later ([LICENSE](LICENSE)). If you change it and let
other people use it over a network, you have to give them your source code too.

The Inter font in `web/font` is under the [SIL Open Font License](web/font/inter-LICENSE.txt), and the
list of words in `core/src/bip39-english.txt` is the one from Bitcoin's BIP39.
