# Meetings

Up to ten people meet with a link. Whoever starts the meeting needs Drive and a server. Everybody else needs a browser and nothing more, not even an Allodial Key.

## 1. Starting one

In Drive you press *Add* and then *New meeting*. In the calendar you open an event and press *Add a meeting*, and the link goes into the invitation that your guests get.
On the day, *Start the meeting* is on the event. Any of your computers can start it, since the key for the meeting is kept in the event, encrypted like the rest of the calendar.

There are two kinds of link:

- **You let people in.** Somebody who opens the link types a name and waits. You see the name and say yes or no. Anybody can type any name, so look at who appears.
- **Anybody with the link comes in,** also when you aren't there. This is for a family or a team that meets every week.

The kind is part of the link. If you change it, you get another link.

Inside you can turn off the microphone and the camera, share a screen, raise a hand, and write to everybody. What is written is gone when the meeting is over. Whoever runs the
meeting can take somebody out, let somebody else run it too, and end it for everybody.

It works in browsers that have WebCodecs, such as Chrome, Edge and Brave. A browser that lacks something says so before anything else happens. The apps for the
phone and the desktop open a meeting in a window of its own, with the page that came with the app and not the one from the server. On a phone it goes on while you use something
else, and Android shows that it does. A link that somebody sends you opens in the browser.

## 2. Running a server for meetings

Browsers give out the camera only to a page with `https`. So a server for meetings needs a name and a certificate, and a small program in front that has both, such as Caddy.

    allodial-drive serve FOLDER ADDRESS https://meet.example

The program in front passes everything for `meet.example` on to `http://127.0.0.1:7392`. With Caddy, this is all of its configuration:

    meet.example {
        reverse_proxy 127.0.0.1:7392
    }

Whoever has a place on the server can hold meetings there, two at a time. If the place belongs to a plan, what the meetings pass on counts as traffic. When the month's traffic is used up,
the voices go on and the pictures stop.

One person who sees somebody large and eight others small receives about 3 Mbit/s. A meeting of ten can take 14 GB an hour.

## 3. How it is encrypted

Each person's browser encrypts what it sends, and only the browsers of the others can open it. The server passes it on and has no key. It uses the same parts as the rest of the suite:
secp256k1, SHA-256, HMAC-SHA512 and ChaCha20-Poly1305. The code is in [core/src/meet.rs](../core/src/meet.rs).

**The key of the meeting** is a random secret. Its public key is what the link holds, behind a `#`, and browsers never send what stands there to a server. The server knows the meeting by a hash of it.

**Each person** has a key pair that is made when the page opens and is never kept. Whoever runs the meeting signs a list with the public keys of everybody in it. Your browser takes a list only if the signature is
right, if it is newer than the one before, and if your own key is in it. In an open meeting that nobody has signed a list for, whoever shows that they have the link is in.

**For sound and pictures** each sender makes a random key and gives it to each person on the list. All of them make a new one whenever somebody comes or goes. So whoever comes in later can't
open what was said before, and whoever was taken out can't open what comes after.

**Names, raised hands and what you write** are encrypted in the same way.

## 4. What it doesn't protect

- The server sees how many people there are, from which addresses, for how long, and how much each one sends. From that it can tell who is talking.
- **A guest gets the page from the server.** If somebody takes over the server, they could give a guest a page that passes the key on, and then they would hear the whole meeting. This is so with every meeting that opens in a
  browser without installing anything. In Drive, the page is Drive's own, both for whoever runs the meeting and for a guest who opens the link from their calendar.
- Whoever is in the meeting and works together with the server could send something in the name of somebody else who is in it.
- The server can hold back a new list. Whoever runs the meeting signs the number of the newest one every few seconds, so a browser that hears of a newer list stops sending until it has it. If the server holds back both, the keys don't show it.
- Anybody who is in the meeting can record it.
- A large quantum computer could break the curve one day. Somebody who recorded a meeting would then also need its link to open it, so a link that went out by plain email may not hold them up.

## 5. Bad connections

Everything goes over ordinary connections of a browser, which wait when something is lost on the way. So each voice travels over two connections of its own at once, and what comes first is played.
Pictures give way before voices do: first those that can be left out, then the large ones.

This was measured with a made-up bad line, between a server and two people for each case. *Lost* is how much of what is sent has to be sent again.

| One way | Lost | 99 of 100 pieces of voice were there within | Longer gaps than 0.2 s, with 0.15 s played later |
|---|---|---|---|
| 20 ms | 1 % | 55 ms | none |
| 20 ms | 3 % | 80 ms | none |
| 60 ms | 1 % | 181 ms | none |
| 60 ms | 3 % | 260 ms | none |

In the last case only about 37 of 100 large pictures and 71 of 100 small ones came. Nobody has held a real meeting with ten people over the internet with it yet.
