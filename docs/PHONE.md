# The app for phones

One Android app has all of the suite except Messages, which is an app of its own. It shows the same page as the desktop app, and the same Rust
code keeps the files. This is an early version that has only been tested in an emulator so far, and nobody outside the project has reviewed it.


## 1. How it's built

The page, the engine and the host are all inside the app. There is no server and no open port.

- **The page.** Android's WebView opens `https://allodial.invalid/`. Nobody can own a name that ends in `.invalid`. Each request that the page
  makes is answered inside the app, from the files that were built into it, and everything else gets a 404. The page has the same security rules
  as on the desktop.
- **The host.** The page's worker sends its sealed blocks to the host in the app, which keeps them in the app's private storage. It gets to see
  exactly what a server would. [STORAGE.md](STORAGE.md) says what that is.
- **The bodies of requests.** WebView doesn't show an app what a request carries, so the worker puts it in a header (`web/phone/send.js`). Large
  files go through in pieces of 1 MB and never as one long text.
- **What only an app can do.** The app gives the page one end of a message channel when it has loaded, and only to that address. Choosing where
  to save, the camera, printing, the lock and the icons go through it as short messages, which `MainActivity.heard` lists. There is no
  JavaScript interface that a page could look for.

| Where | What |
|---|---|
| `phone/src` | the window, the view, the lock, and files in and out, in Java |
| `phone/native` | the few functions that Java calls in Rust, and the C between them |
| `phone/icons.mjs` | makes the icons from `web/icons.js` |
| `web/phone` | what the page does differently on a phone |
| `phone/try.mjs` | goes through the app in an emulator |


## 2. The network

Only Mail needs the internet. Android gives that permission to a whole app, but an app can take it away from some of its processes, and this one
does. The process that shows the page has no network at all. A second, small process carries the encrypted bytes between Mail and your provider,
and it only connects to the ports for mail.

This matters because WebView has a life of its own. When it sees fields to fill in, for example, it asks a server of Google about them. In this
app it can't.


## 3. Your key

On the first start you can create an Allodial Key, sign in with another device where Drive is open, type the words of a key you have, or look around
with test words that everybody knows. The Allodial Key app and a signing device can't be used on a phone yet.

Signing in with another device takes no words. The two read a code from each other's screen, and [STORAGE.md](STORAGE.md) has the protocol in
section 2. It works the other way round too, so a phone can add a laptop. Whoever holds the phone while Drive is open can do that, since the app doesn't
ask for your fingerprint again. The key is the same on both then, and each still has its own files.

As on the desktop, the page keeps the key of Drive sealed, and the lock for that seal is 32 random bytes. They are in the app's storage,
encrypted with ChaCha20-Poly1305. The key for that comes from HMAC-SHA256 with a secret in Android's key store, which the app can use but never
read. Your words themselves are never stored.

If you turn on "Ask who it is" on the Phone page, the key store only does this after your fingerprint or your screen lock, each time the app
starts. The app also asks after a minute in the background, but then only covers the page, since Drive stays open in memory.

If you remove the screen lock of the phone, Android deletes that secret. Drive then asks for your words once more. Your files are still there.

While words are on the screen, Android takes no pictures of it. The keyboard is told to treat them as a password. A keyboard is still an app that
sees what you type, so use one you trust.


## 4. What is on the phone

The files are only in this app. Android's backup and moving to a new phone leave them out. If you lose the phone or remove the app they are gone,
so keep a copy of what matters somewhere else.

Everything Drive stores is encrypted. These are the exceptions.

- WebView writes a file to the app's private storage, unencrypted, if it is too large for the memory it allows itself. On a phone with 2 GB that
  was a file of 45 MB. The app deletes these when it starts the next time. Until then they are protected by Android, which keeps apps apart and
  encrypts the storage of the phone, and by nothing of ours.
- Small settings of the page, such as whether files are shown as pictures or as a list, are stored as they are.
- What you save to the phone, share or print leaves the app, and is as readable there as any other file.


## 5. The camera

Android asks you about the camera when it is needed for the first time, to take a photo or to read a code from another screen. Only Drive's own
page gets the picture, and the picture stays inside the app. Nothing in the app can use the microphone, since it never asks Android for it. The
camera goes off when you leave the app. If you said no and changed your mind, you can allow it in Android's settings, and Drive shows a button that
opens them.


## 6. Icons

The app starts with one icon, for Drive. Ten more on the first day would fill a screen with programs you may never open. On the Phone page you can
turn on an icon for each program, and it opens straight there. These are real icons among your apps. A shortcut that an app pins to the home
screen would have carried a small Drive sign in its corner. Your first four favorites are also there when you hold the Drive icon.

All of them open the same window. Two windows on the same notes at once wouldn't be safe.


## 7. Building and installing it

You need the Android SDK with build tools 36 and platform 36, NDK 26, a JDK, Node, and Rust with the target `aarch64-linux-android`. There is no
Gradle and nothing is downloaded. `web/build.sh` has to run first, since it makes the engines.

    phone/build.sh
    adb install -r target/phone/allodial-suite.apk

The app needs Android 11. It is signed with a throwaway key that the script makes on the first run, in `~/.local/share/allodial-suite-try`, and
the script prints the SHA-256 of its certificate. A later version only installs over an earlier one if both have the same key. `KEY` names another
file for it.

For the tests, `phone/build.sh emulator` builds one for the emulator that can be looked into from outside.

    node phone/try.mjs emulator-5554 target/phone/allodial-suite-emulator.apk

That deletes what the app has in the emulator. It checks the first start, a document that survives a kill, files from and to other apps, the back
button, the camera, rotation, dark and light, coming back after Android ended the app, the icons, that nothing but Mail's process may use the network, that
nothing readable is in the storage, and that a backup gets nothing.


## 8. What it can't do yet

- Reach the Drive on your computer
- Use the Allodial Key app or a signing device
- Tell you about new mail or an event while it is closed
- Print a mail
- Run on an iPhone
