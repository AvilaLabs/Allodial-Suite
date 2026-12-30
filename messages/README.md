# Trying out Allodial Messages

This is a first version that nobody outside has checked, so write nothing that has to stay private. How it works and what it doesn't do is in
[docs/MESSAGES.md](../docs/MESSAGES.md).

You need a host, which is a program on your computer, and two people. A person is the app on a phone or a program in the terminal.


## The host

```
cargo run --release -p suite-messages-run -- host FOLDER 7600
```

Your messages are kept in the folder, sealed. Only programs on the same computer can connect.

To let phones reach it, write the address of the computer at the end, such as `192.168.1.20` or `home.example`. The host prints a code then, as letters and as a
picture to scan. The connection is protected, and only somebody with the code gets an answer. Your firewall has to let the port through.

```
cargo run --release -p suite-messages-run -- host FOLDER 7600 192.168.1.20
```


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

The last line is only for a phone that reaches the host through the cable. Start the host with the address `127.0.0.1` for that, and repeat the line each time
you plug the phone in.

1. When the app starts, scan the code that the host printed, or paste its letters. Then create a key, or type the words of one that you have.
2. On the first phone tap the plus and *Show my code*.
3. On the second tap the plus and *Scan their code*. If it is new, scan that code at its first start.

The build is signed with a key that is made on the spot and is only good for this. A build for the emulator can be debugged, which means that
somebody with a cable can read its notes. One for a phone can't.


## A person in the terminal

```
cargo run --release -p suite-messages-run -- person FOLDER 127.0.0.1:7600 2 Ben
```

The number is one of the four sets of test words. It prints what you can write when it starts.


## Calls

A host with a code also connects calls. It uses the same port for them, but with UDP, so a firewall has to let both through. If UDP is blocked somewhere, calls
go over the protected connection like everything else and are a little worse.

A person in the terminal can call from a browser on the same computer. We tried Brave, and any browser built on Chromium should do. Write

```
calls|7642
```

and open the link that it prints. The page is only there for this computer and for whoever has the link. The browser asks for the microphone and the
camera when you call or answer, and a red line stays at the top as long as they are on.

Calls go through the host unless you say where this computer can be reached in your network. Then those whom you have checked can also connect directly, over
that one address and UDP port. Both only while a call lasts.

```
calls|7642|192.168.1.20:7641
```


## Tests

```
cargo test -p suite-calls -p suite-host -p suite-messages -p suite-messages-run
STORMS=1000-1400 cargo test --release -p suite-messages --test storm many -- --include-ignored
```

`cargo test -p suite-calls --test network -- --nocapture` prints how calls do over made-up networks. `messages/tests/calls_page.py` lets two browsers without a
window call each other, with sound and pictures that they make themselves.

`messages/phone/try.mjs` goes through the app in an emulator, with a person in the terminal on the other side. It deletes the app there first and touches
no other device. With a folder at the end it leaves a picture of each page, light and dark.

`messages/phone/try_calls.mjs` does the same for calls, with a browser without a window as the other person. It also makes the screen of the emulator smaller
until it is done, so that a slow computer keeps up.

`messages/phone/try_sleep.mjs` tries whether the app still rings when the phone lies there asleep, after it was restarted, updated or without a network, and
whether it notices that Android has been told to hold it back. It takes about 40 minutes. The processor of an emulator never sleeps, so a real phone has
to be tried as well.

`messages/phone/test/ReachTest.java` runs on a computer and checks what the app says when something stands in the way of a call.

```
messages/phone/build.sh emulator
node messages/phone/try.mjs emulator-5554 target/messages-phone/messages.apk target/release/allodial-messages FOLDER
```

That build allows pictures of every page, since a test has to see them. `build.sh closed` makes one as people get it, and with that one the same program checks
that the pages with the words or a server's code come out black. `FIRST=1` in front ends it after the first start.

`messages/tests/allodial_key.py` compares keys and signatures with the Allodial Key repository.
