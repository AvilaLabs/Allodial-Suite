# Trying out Allodial Messages

Everything here uses test words that everybody knows. Write nothing private. How it works and what it doesn't do is in
[docs/MESSAGES.md](../docs/MESSAGES.md).

You need a host, which is a program on your computer, and two people. A person is the app on a phone or a program in the terminal.


## The host

```
cargo run --release -p suite-messages-run -- host FOLDER 7600
```

Your messages are kept in the folder, sealed. Only programs on the same computer can connect. With `near` at the end, everybody in your own
network can too, and the connection isn't protected.


## The app

You need the Android SDK with build-tools 36.0.0 and platform 36, the NDK 26.3, a JDK 21, and the two Rust targets
`aarch64-linux-android` and `x86_64-linux-android`. Nothing is downloaded.

```
messages/phone/build.sh phone
```

This makes `target/messages-phone/messages.apk` for Android 11 and newer. Turn on USB debugging on the phone, connect it, and install it.

```
adb devices
adb -s SERIAL install target/messages-phone/messages.apk
adb -s SERIAL reverse tcp:7600 tcp:7600
```

The last line lets the phone reach the host through the cable, and has to be repeated each time you plug it in. Then `127.0.0.1:7600` in the
app is right. Do the same with the second phone, and take another number there.

Without the cable, start the host with `near`, write the address of the computer in your network with `:7600` behind it, and tick the box
under it. Your firewall has to let the port through.

1. On the first phone tap *Invite*, write a name and make the invitation.
2. On the second tap *Answer an invitation*, write a name and scan the code.
3. The second phone shows a code now. On the first, tap *Scan their code after that*.

The build is signed with a key that is made on the spot and is only good for this. It can be debugged, so somebody with a cable and an unlocked phone can
read its notes.


## A person in the terminal

```
cargo run --release -p suite-messages-run -- person FOLDER 127.0.0.1:7600 2 Ben
```

The number is one of the four sets of test words. It prints what you can write when it starts.


## Tests

```
cargo test -p suite-messages -p suite-messages-run
STORMS=1000-1400 cargo test --release -p suite-messages --test storm many -- --include-ignored
```

`messages/tests/allodial_key.py` compares keys and signatures with the Allodial Key repository.
