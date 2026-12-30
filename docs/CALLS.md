# Calls

This is the design of voice and video calls between two people in [Allodial Messages](MESSAGES.md). Section 12 says what is built and what was measured. Nobody
outside the project has reviewed it.


## 1. What a good call is

FaceTime is what people compare with, so we looked for what it does and for what people miss elsewhere.

**What is known about FaceTime.** Apple says that a call begins over its relay and moves to a direct connection if there is one [1]. A study from 2014 [2] is the
best public measurement that we found. It is old, and Apple has changed a lot since. FaceTime began at 700 kbit/s while the others in the study began at 300 to 400. When the network got slower it was
the most careful of the three and always left some of it free, so it didn't cause losses by itself. It sent repair packets as soon as packets were lost, and it cut small
pictures into more packets so that the repair packets had something to work with. It threw away pictures that came too late, where Skype played them faster and fell up to 14 seconds behind. The study found it the smoothest of the three on a
weak mobile network. Its voice took 325 ms on Wi-Fi and 555 ms on mobile data, which is slow. For video apps in general, Apple recommends an encoder without waiting pictures, layers that can be dropped, and repair without a whole new picture [3].

**What people say about Signal.** The reports on its public tracker speak of a picture that is blocky and soft on fast networks with new phones, next to FaceTime, WhatsApp or Telegram on the same phones [4]. In
its source, a call is limited to 2 Mbit/s for sound and picture together, and to 300 kbit/s in the mode that saves data [5]. The camera is read at 1280 by 720. Hardware HEVC on
Android was added to its library in November 2026 [6]. Other reports are about calls that never rang and only show up as missed [7], and about echo on the speaker.

So these are the goals. Each can be measured, and section 12 has what we got.

| | Goal | Why this number |
|---|---|---|
| 1 | Voice from mouth to ear in less than 150 ms when the network itself takes up to 40 ms | below 150 ms most people notice nothing [8] |
| 2 | Less than 1 % of the voice made up at 10 % loss, and the same with and without video | our choice |
| 3 | Sound at most 45 ms before the picture and 125 ms after it | outside of that people begin to notice [9] |
| 4 | No picture stands still for 200 ms or more with up to 5 % loss | our choice |
| 5 | When the network falls to a sixth of its speed, back to normal delay within 2 seconds | our choice |
| 6 | 720p within 1 second of answering if the network has room | "blurry at first" is a common complaint |
| 7 | At least 75 % of a steady network used, with less than 50 ms of waiting in its queue | a full queue is delay for everybody at home |
| 8 | Less than half a second without voice when the phone moves to another network | our choice |
| 9 | A voice call below 65 kbit/s with everything around it, and below 32 kbit/s when saving data | our choice |
| 10 | Rings within 1 second if the other phone is awake | our choice |


## 2. The parts

```
 camera ─ GPU ─ encoder ┐                                       ┌ decoder ─ screen
                        ├ transport ═ relay or direct ═ transport ┤
 microphone ─ Opus ─────┘                                       └ Opus ─ stretch ─ speaker
```

The transport is a crate of its own, `calls/`. It has no sockets, threads or clock in it. It is told what time it is and which bytes came, and says which bytes to send and when
to ask again. So the same code runs in the app, in the caller on a computer, and in a simulator where an hour takes seconds. It has no code from others except the cryptography that the suite uses already.

The camera draws into a texture of the graphics chip, and from there into the encoder and onto the screen. The pictures never pass through the
processor. One pass of the graphics chip is needed because the encoder gets other sizes when the network changes, and restarting the camera
for that would make a gap.


## 3. Keys

Each call has fresh keys that come out of the conversation's own ratchet.

1. The caller makes a random secret of 32 bytes, a number for the call, and a key pair on secp256k1 for this call. They go to the other phone in one block, sealed by the Double Ratchet
   of the conversation (section 4).
2. The phone that rings makes a pair of its own and sends its public half, sealed with a key from that secret.
3. Both mix the secret and the shared point of the two pairs with HMAC-SHA512 cut in halves, as everywhere in the suite. Out come a row of keys for each direction.

Only somebody who can open the conversation gets the secret, so the other end is the contact. The two pairs exist only in memory and are gone with the call. Whoever gets the notes of a phone later, with the ratchet in them,
can't open a recorded call. This is the pattern NNpsk0 of Noise, with the ratchet as the source of the shared key.

**Packets** are sealed with ChaCha20-Poly1305. The number of the packet is the nonce and is never used twice under one key. After 4096 packets, or some seconds of video, the next key of the row takes over and the old one is erased.
The number is sent in 4 bytes that are covered by a hash of the seal behind them, as QUIC does it [10]. So a packet looks like random bytes from the first to the last. A packet that comes twice is dropped.


## 4. Ringing

A message waits for its turn in the common lane. With the pace of one second in the app now, that takes 1 s on average until it is sent and up to 0.5 s until it is read, and about one in twenty
takes more than 3.5 s. With the ten seconds that are planned it would be 10 s and 5 s, and one in twenty would take over half a minute. Nobody would wait for that. So a call needs something else.

**A call can't be hidden from the host.** Two devices send each other a steady stream for minutes, and either it goes through the host or the host helps them to find each other. So the host learns
that these two connections are in a call, whatever we do about ringing. That is why the ring doesn't have to hide in the lane. It only mustn't tell anything more.

**The bell.** The host has one bell for everybody. The caller gives it one block of 1 KB that looks random, and the host passes it on right away to every program that is connected. Each looks whether it knows the tag in front, as it does with the
blocks in the lane, and one of them rings. Nobody asks for a bell of their own, so the bell doesn't tell the host whom it is for.

- *How long it takes.* The caller connects, and the block goes out on connections that are open already. That is three to four trips to the host and back, or some tenths of a second.
- *The others on the host* get the block too, and could learn that somebody is being called. So the host rings with random bytes as well, twenty minutes apart on average and at random times. Only the host knows
  which ones are real. Each of them wakes every sleeping phone for a moment, which is why there aren't more.
- *Bounds.* A connection may ring once in three seconds. The whole host rings at most sixty times a minute for calls, and sixty times for everything else. A ring is kept for 45 seconds, so a phone that had just lost its connection still rings.
- *Messages* use the same bell with blocks of the same size, unless one of the two people doesn't want that. A call never waits for them. They go over another connection, and the host counts a ring as a call if the same connection has just asked for a room, which only a call
  does. [Allodial Messages](MESSAGES.md) says in section 6 what the host sees of messages because of that.

A line about the call also goes through the conversation as a record like any other, of kind 44. It is what shows *Missed call* later, and it rings by itself if it comes within 45 seconds and the bell didn't.

**"Ringing" means that it rings.** The caller sees *Calling* until the other phone has said that it shows the call, and the app says so only after Android has taken the notification and may show it. After 12 seconds without that the page says *Can't reach their phone* and goes on trying. If nothing
comes of it, the caller can leave a voice message with one button, and the other side finds the missed call when their phone is back. If the other phone is on silent, on Do Not Disturb, or has muted you, you still see *Ringing*, so nobody finds that out by calling. A phone shows a call only after
it has heard something from the caller, so it never rings for a call that is over.

If both call each other at the same moment, they are connected without ringing. Whoever hangs up and calls again right away waits up to three seconds longer, since the host doesn't let anybody ring more often, and the new call takes the place of the old one on the other phone.

### Why other messengers miss calls

We read what people and developers wrote in the public issues of Signal for Android, and Android's own rules.

| What happens | Where it is described | What we do about it |
|---|---|---|
| Android or the maker of the phone holds back the push message from Google because of battery optimization | Signal's developers name this as the most common cause [23], and it is one of the causes in [24] | No push message. The app asks for the exemption from battery optimization and notices when it is gone |
| The message about the call comes more than a minute late, and is then shown as a missed call | [24] | The ring has a way of its own, and doesn't wait behind messages |
| The clocks of the two phones are minutes apart, so a new call looks like an old one | [7] | The time in a ring isn't compared with the phone's clock. The host keeps a ring for 45 seconds, and that is what counts |
| The connection is dead and nobody notices, once or twice a day until the network changes | [25], on phones without Google's services | The host has to say something at an agreed time. If it doesn't, the app connects again |
| It rings, but nothing is on the screen, or it is on the screen and makes no sound | [26], [27] | The app looks whether Android would show and sound a call, and says what is wrong |
| The maker ends apps by rules of its own | [28] has a list by maker. Samsung, Xiaomi, OnePlus and Huawei do it most, and Google's own phones don't | The app can't see it. On phones of these makers it says where to look |

### A phone that is asleep

Android stops the network of an app some time after the phone was put down, and wakes it only every now and then. An app that the person exempts from battery optimization may keep its network, and Android accepts asking for that from a messenger that doesn't use Google's push service [11].

**How it stays reachable.** The app has one open connection to its host, on which nothing is sent. The phone sleeps. When the host sends something on it, the radio wakes the phone, the app gets some seconds, and it rings.

**How long it can be quiet.** Networks in between forget a connection on which nothing happens. Of 73 mobile networks in a study from 2011, 11 did so within ten minutes, and 48 kept it for more than half an hour [29]. So the app finds out for each network what it allows. It begins with 100 seconds and tries 4, 9 and 15 minutes
on a second connection, while the first one goes on with what is known to work. No call is missed for finding out. At the agreed time the host answers on its own, so its answer wakes the phone and no alarm is needed.

**What brings it back.**

- If the answer doesn't come, an alarm wakes the phone shortly after, and the app connects again.
- Another network, the end of the time in which Android held the network back, and turning on the screen make it look right away.
- Android starts it again after it was ended, after an update and after a restart of the phone.

**What it costs.** With 15 minutes and the random rings that is some 140 short wakeups a day by our count, and each ring for anybody on the host is one more. Nobody has measured what that does to a battery. What it may be is under *How many phones one host can have*.

**Ways to receive.**

| *Receive messages* | While the phone sleeps |
|---|---|
| Right away | This is how a new app begins. Calls and messages come at once, a message up to ten seconds later if the phone was in use within the last minute. The server sees when you write to somebody, but not to whom or what |
| Now and then | Calls ring at once, and messages come within about a quarter of an hour. The server doesn't see when you write |
| Now and then, and this phone stays awake | The phone doesn't sleep, which takes much more of the battery |
| Only while it is open | Nothing comes, and callers are told that the phone can't be reached |

**Why a message can take ten seconds.** Whoever was heard within the last minute is probably still awake, and then the message comes by the usual way without a ring. Only if no answer has come after ten seconds does the phone ring for it. A phone that has just gone to sleep gets its message that much later. Without this rule each message of
a conversation would ring, and the server would see when each one is written. After a minute without a word from them it rings at once. In a test with two programs on one computer it took 9.3 s within the minute, and 11 ms after it.

**The app checks itself.** After the first contact it asks once for what Android wants to have allowed. Later it only speaks up when something that worked is gone, with one button that leads to the right page. *Settings, Calls, Does this phone ring?* lists everything that stands in the way, also Do Not Disturb and silent mode, and
lets the host call the phone after 20 seconds to try it.

### How many phones one host can have

Each ring wakes every sleeping phone on the host, whomever it is for. Most of what that costs is the radio, which stays on for some seconds after the last byte. On 4G that was 0.3 J and 1.8 J in two networks in 2021, on 5G without 4G beside it 6 J, and 11 J on the
fastest bands of 5G, from the power and the times in [33]. An older study has 13 J for LTE [34]. On Wi-Fi it is far less. What the phone itself takes meanwhile comes on top, and we haven't measured that.

So we count with 2 J and with 8 J for one ring. A battery of 5000 mAh has about 69,000 J. We also assume that each person causes 20 rings a day. That is a guess. WhatsApp's 100 billion messages a day [35] are about 50 for each of its two billion users at that time, and those in a row ring once, as do few between two people who are both awake.

| Phones on the host | Rings a day | Battery a day at 2 J | at 8 J |
|---|---|---|---|
| 10 | 200 | 0.6 % | 2.3 % |
| 25 | 500 | 1.4 % | 5.8 % |
| 50 | 1000 | 2.9 % | 12 % |
| 100 | 2000 | 5.8 % | 23 % |

With 3 % of the battery a day as the limit, one host can have **between 13 and 52 phones** that receive right away in a mobile network. That is enough for a family or a small club. Rings for calls count the same, and there are fewer of them. None of this was measured with our app.

**Wards** would be the way to more. This is a sketch, and nothing of it is built.

- The host has several bells, called wards. Each phone waits at one of them. It tells its contacts which one through the conversation, and whoever rings names that ward. Only the phones there wake up, so a ring costs as much as on a host with that many phones.
- The server then learns that the ring is for one of the N phones in that ward. With one bell it only learns that it is for one of all.
- A phone has to stay in its ward. If it moved, the host could compare who was there each time, and few would be left after some moves.
- Over time it says more than one ring does. If A often rings the ward of B, and B often the ward of A, the host has two groups with a lot between them, and who picks up the phone afterward does the rest.
- The host says how many wards there are, and the phone draws its own, so the host can't put somebody into a ward of their choice. But a host could invent phones to make a ward look full. The app can't notice that, so N is only as true as the host is honest.
- With N at 25 the cost stays at 1.4 to 5.8 % a day by the table, however large the host is. Random rings for nobody are needed in each ward.
- Calls would lose less, since the host learns the two connections of a call anyway.

### What can't be promised

- A phone that is off or without a network doesn't ring.
- After a restart the app can't read its key until you have unlocked the phone once. Some phones restart at night for an update.
- If you force the app to stop in Android's settings, Android doesn't let it start until you open it.
- If the host loses its power without a word, the app finds out at the next agreed time, after 15 minutes at most and a little more. The same is true for a network that forgets a connection earlier than it used to.
- Without the exemption from battery optimization the phone rings only when it happens to be awake.
- The rules that some makers add can end the app in spite of all this.

### What Google's push service would add

Phones with Google's services keep a connection to Google anyway, and Google can wake the phone over it. A host could ask for that as a second bell. It would help on phones on which the exemption is refused, or on which the maker ends our app but leaves Google's services alone. It isn't a cure, since Signal uses it and has the
problems above. Android may also deliver such messages late if they don't lead to a notification [30].

Google would learn from which project a push message comes, for which installation of the app it is, and when. Google says that it keeps the identifier of the installation until it is told to delete it [31]. A letter by a US senator says that governments have asked Apple and Google for such records, which can show which app got a message, when, and the phone
and the account it belongs to [32]. The words of a message wouldn't be in it. With random rings the times would say less, but not that somebody uses this app. Every host would also need access to one common project at Google, or a server of ours in between, and Google could turn it off for everybody.

We haven't built it. If the way above turns out to fail on certain phones, it could be offered for them, off unless somebody turns it on.


## 5. How the two find each other

Both work out the same name for a *room* from the call's secret. Each asks the host for a place in that room over its protected connection and gets a ticket, which is 8 bytes to
show and a key. From then on everything goes over UDP. The phone shows its ticket in a small sealed packet, and the host remembers the address that it came from. Whatever comes from one address of a room goes to the other one as it is.

So a media packet carries nothing extra on the way through the host, and the host has nothing to open. If the address of a phone changes, it shows its ticket again.

1. **Through the server first.** The room is open while the phone still rings. So ringing, answering and declining take one trip to the host and back, and there is sound right after the tap.
2. **Then directly, if both want that.** Once the call was answered, both send the addresses at which they could be reached, sealed for each other. One is the address in their own network and one is what the host
   saw. Both send test packets to all of them. If one works in both directions the call moves there, and there is no gap, since each packet can come over any way. An address that never answers gets some thirty short packets and then one
   every two seconds, so a contact who names the address of somebody else can't flood them.
3. **Back to the server** if the direct way stops working. The voice comes every 20 ms, so after 100 ms without it a phone sends over both ways, and the first packets carry the last eleven frames, so nothing that was said is lost.
   It goes back to the server as soon as the voice arrives there and still not directly, and sends a new whole picture at once.

**Who gets your address.** Direct means that the other person learns the internet address of your phone, and that says roughly where you are. So a call goes directly only if both of
you have checked each other, by the four words or by scanning, and neither has turned on *Always use the server*. It is also never sent before you tap *Answer*. Otherwise a contact could look up where you are by
calling and hanging up.

**Another network.** When the phone goes from Wi-Fi to mobile data, the program opens a new socket at once, shows its ticket there, and sends the voice over both for two seconds. The keys and the call stay the same.

**Where UDP is blocked** the same packets go through the protected connection to the host. That works everywhere the messenger works, and it is worse when packets are lost, since TCP holds everything back until the lost one was sent
again.

**The relay is bounded.** 256 rooms with two places each, 8 Mbit/s in each direction of a room with a short burst above it, and 60 Mbit/s for all of them together. It counts what comes in, and sends the same amount out again, so the
server's line needs 60 Mbit/s each way. A side of a call sends up to 4 Mbit/s over the server, so a call that both sides hold with the best picture takes 8, and seven of them fit. With the voice alone it is at most 0.3 Mbit/s for a call, so about 200 fit.
With more than that, packets of all calls are dropped, voice included, until each sends less. Calls that go directly take nothing of it. The lines that wait for calls or carry one are counted apart from those for files and messages, 512 of each, so neither
can take the room of the other. The relay keeps no packet: each goes on at once or is dropped. A ticket is given only over the
protected connection, so nobody without the host's pass gets one, and a packet from an address without a ticket gets no answer. The answer to a ticket is never longer than the question, so it can't be used to flood somebody. A room that nobody
uses for a minute is closed, unless its call went on directly.


## 6. Who learns what

| | Through the server | Directly |
|---|---|---|
| **The host** | that two of its connections are in a call, their addresses, when it began and ended, whether there is a picture, and how much moves in it, from the amount of data | that two connections met in a room, their addresses and when. Not how long they talked, unless one of them changed its network or the direct way failed |
| **The other person** | not your address | your address |
| **Somebody who watches your network** | that you exchange a steady stream with the host, how much and how long. They will see that it is a call | the same, and the address of the other person |
| **Somebody who watches the host's network** | which two addresses exchange the same stream | that two addresses showed up at about the same time |
| **Other people on the host** | that something rang, not for whom, and not whether it was a call or a message (section 4) | the same |

Nobody of them can hear or see anything, or tell who the two people are by name. An address often says it, though, to somebody who can ask the provider.

**Voice has no pattern.** If each packet is as long as its sound needs, the lengths alone give away the language and even parts of what is said [12], [13]. So every packet of a voice call has the same length and there is one
every 20 ms, whether you speak, listen or have muted yourself. The lengths only change when the network does, which RFC 6562 finds acceptable [14]. In a video call that holds for the voice packets
too. What the two programs tell each other, such as that a microphone was turned off, goes in a packet of its own, always of one length. So somebody who watches can see that there was something to tell, but not what.

**A picture has one.** More bytes are needed when more moves. Sending the full rate all the time would hide that and cost two or three times the data and battery. We don't do that, and say so here. The packets are spread evenly over the time between two pictures, so single pictures
don't stand out much.


## 7. Voice

Opus at 32 kbit/s, one frame for each 20 ms, with Android's own encoder and decoder. Opus is made for speech and music and is free to use [15].

- **Constant length.** Android's encoder can be set to a constant rate in newer versions. In older ones the length varies a little. All are filled up to 80 bytes, and a frame that is longer is left out and made up at the other end.
- **Loss.** Android's encoder has no error correction turned on. So a packet carries its own frame and, if packets are being lost, one to three earlier ones again. When one is lost its frame is in the next, 20 ms later. How many copies there are depends on how many
  voice packets got lost in a row, by the reports of the other side.
- **Uneven arrival.** Frames wait in a buffer. Each possible length has a price, which is its delay and 15 ms for each percent of the frames that would come too late, and the cheapest one is used. If it has to become shorter or longer, the sound is stretched or pressed together by single periods of the voice, which
  keeps the pitch. The same evens out that no two clocks run equally fast.
- **Copies need room.** If the line is so slow that the voice itself fills the queue, more copies would only lose more of it. So there are only as many as the rate has room for, and fewer still while a queue stands.
- **What is still missing** is made up from the last period of the voice, and fades out within 60 ms.
- **Echo, noise and volume** are handled by the phone, by opening the microphone for communication.

The voice goes before everything else. It doesn't wait behind the picture, its packets aren't dropped when the network gets slow, and the picture gives up its data first.

When saving data, Opus runs at 16 kbit/s and two frames share a packet.


## 8. The picture

**Which codec.** Each phone tells what it can encode and decode in hardware, and at which size. The first of these that both can do is used: AV1, HEVC, H.264. A codec that would run on the processor isn't offered, except for H.264 when there is nothing else, since
every phone and computer can do that.

**A computer without such a chip.** Many browsers on Linux don't use the graphics chip for video, so the processor does all of it, beside whatever else the computer has to do. The page then only offers H.264, sends 360 lines at first, and asks for 540. The smallest that it goes down to is 180 lines, 15 a second. It only gives the pictures up if the voice suffers, not because they are slow. It watches how long each picture takes
and whether they come out as evenly as they came in. Is that not so for a second, it goes one size down. It goes up again after some seconds in which all was well, and waits twice as long each time that this was too early. A steady 30 pictures a second go before sharper ones.

**No waiting.** The encoder may not hold back or reorder pictures. The transport also knows pictures that no other one builds on, which cost a thirtieth of a second and no repair when they are lost. The app doesn't use that yet, since phones offer it in different ways.

**Packets** have up to 1200 bytes and leave evenly spread, at 1.3 times the average rate. When the network has little room they are shorter, so that the voice never waits long behind one.

**Repair,** in this order.

1. *Repair packets sent ahead.* Each is a mix of all recent packets that the other side hasn't confirmed yet, computed in GF(256), as in RFC 8681 [16]. Any one of them can replace any lost one. A window that slides over several pictures stands up to a row of losses better than
   repair within each picture [17]. How many there are depends on the loss and on how long asking again would take. Without loss there are none.
2. *Asking again.* The receiver says what came and when, 25 times a second and at once when something is missing. That goes along with the voice and takes no packets of its own. What is missing is sent again if it can still be of use.
3. *A late picture is still decoded* and not shown if a newer one is there, so the ones that build on it are whole. If all of them are late, some are shown, about ten a second. Without that the picture stood still for up to 4 s on a busy computer, until it had caught up. In the simulator a screen that takes each picture 0.4 s late showed nothing at all any more, and now shows 16 a second.
4. *A new whole picture* is asked for when something is missing for longer than 400 ms or three round trips. It is large, so it is the last resort. One that is still on its way out isn't begun again, or on a slow network each would be cut off by the next. When it is there, older pictures that still wait for the decoder are dropped.

**Nothing may stop the picture for good.** A part of the phone can fail without saying so, and then something has to notice:

- *The decoder can't go on.* It asks for a whole picture at once, then after half a second, and more and more seldom up to every four seconds as long as it doesn't help.
- *The decoder takes nothing.* It has 3 s to begin, since a busy phone needs a second and more for that. After its first sign it counts as stuck when a picture has waited for a second and nothing came out in that time, and is made again. Before, 0.4 s without room were enough, also at the start. On a busy phone it could then be ended while it was still beginning, again and again.
- *The decoder is too slow.* If more than ten pictures wait for a second, smaller ones are asked for, down to 180 lines, and larger ones are tried again after 15 s or later.
- *The encoder can't be made, or its surface is gone.* It is made again, and after three failures in a row the next codec takes its place, or a smaller size if there is no other.
- *The encoder takes pictures and gives none.* After ten without an answer in a second, or one that isn't accepted within a second, it counts as failed.
- *Hardly any room is left.* Below 90 kbit/s for the picture only half of it is used, since a mistake about the room would cost the voice more than the picture gains. Below 40 there is one a second. If there is less than 10, or no picture went out for three seconds, the other side is told that
  none comes. It comes back by itself from 20 on, and each time that this was too early it waits twice as long before the next try.
- *The microphone gives nothing.* Pictures are put in time by the voice, and after two seconds without one the phone's own clock takes its place.

**Softer, not frozen.** The size follows the rate, from 1920 by 1080 down to 320 by 180, with some distance between going down and up so that it doesn't jump back and forth. Below that there are fewer pictures per second. At the very end the picture
stops, the page says that the connection is weak, and the voice goes on.

**The phone itself may be the slow part,** because it is old, hot, or busy with something else. Then the voice would have holes although the network is fine, since the pictures take the processor away from it. Two things stand against that.

- The threads for the microphone, the speaker and the packets run before those for the pictures and the pages. Android gives them the priority that it has for sound.
- The app watches three things that happen at even times if all is well: a frame comes from the microphone, the speaker takes some sound, packets are sent. It also counts each piece of the other person's voice that was here and wasn't played in time, and that counts double. If there is too much of all this, the pictures give way one step at a time, both our own and the ones that we ask the other side for.

| Step | Ours | Theirs |
|---|---|---|
| 1 | 540 lines, 15 a second | 540 lines |
| 2 | 270 lines, 10 a second | 270 lines, 15 a second |
| 3 | 180 lines, 3 a second | 180 lines, 10 a second |
| 4 | none, and the camera is closed | 180 lines, 5 a second |
| 5 | none | none |

A single stop of the phone changes nothing. It doesn't put off the way back either, and it doesn't end a try, since a phone that stands still for a moment every few seconds would never get its picture back then. After a long rush only the last few seconds of it count. After 15 seconds without trouble it goes one step back up. If that was too early, it waits twice as long before the next try, up to two minutes. Without any picture of ours the first try comes after 3 seconds,
since much begins at once with a call and may be over by then. The next ones come after 12 and 48 seconds, and then every two minutes. From step 4 on the page says that the phone has too much to do and that the picture waits. The other person reads that their phone has too much to do and that the picture comes back by itself, or that their network
is too slow for one. An older app only takes it as a camera that was turned off.

**Opening costs once.** When a kind of pictures begins again, the camera, the encoder or the decoder has to be opened. That can cost a slow phone a second, and says nothing about what the pictures cost after that. So for the first two seconds a try only ends if a second or more is lost, and what was lost until then is forgotten. Before, such a try ended after 1.2 to 1.4 s each time, even on a phone that had nothing else to do any more, and the picture stayed away for 100 s and longer.

**A little more sound kept ready.** If a piece of the voice was here and the phone didn't get to it in time, it keeps 10 ms more of the voice ready from then on, up to 50 ms. It gives them back one by one, each after 20 s without such a hole. That much later the voice is heard on a phone that often stands still for a moment, and on no other.

Each step is written down, with the time, the reason, and how late the sound or the packets came at the most. The hidden page with the numbers has the list below each call, and the tests on the emulator print it.

How quickly that happens, in the simulator:

| | What came out |
|---|---|
| A good phone stands still for 0.2 s, or for a whole second, or for 0.2 s every five seconds | it stays at step 0. The picture stops for as long as the phone does, and goes on |
| Three stops of 0.4, 0.2 and 0.1 s within 1.5 s, or 0.04 s ten times a second | step 0 as well |
| 0.3 s in every second, for five seconds | step 2, so there still is a picture, and all of it is back 29 s after the last stop |
| Much too slow for 30 s | the first step after 2 to 4 s |
| Much too slow for the first 15 s of a call, so that all pictures were given up under the rule before | the next picture 0.5 s later at the most, once the phone had recovered for 5 s. Under the rule before it took more than 25 s |
| So slow that one picture takes a second or more, for five minutes | at one second a picture ours stays, small and three times a second. At two seconds it goes after 15 s, and three tries to bring it back fail, 6, 21 and 72 s later. At five seconds it goes once, after 19 s. After the first half minute the other person hears 0.8 to 1.7 % of the voice made up, and the one with the slow phone 0.04 %. Until then the other person hears 24 to 67 % made up, since the simulator lets the pictures go before the voice, which a phone doesn't |
| Too slow for 20 s, then nothing else to do any more, and opening the camera or the decoder stops the phone for 0.9 to 1.3 s in all | the picture is back 11 to 12 s later and stays, and all of it is back after 55 s |
| Much too slow for the first 15 s, and after that it stands still for 0.2 s every 2.5 s | the next picture comes 0.7 s later at the most, counted from 5 s after the rush, and then all of it step by step |
| Much too slow for ten minutes | 13 to 15 changes in that time. It tries to go up after 15 s, and later about every two minutes |

**Together with the voice.** Both carry the time at which they were recorded. The picture waits if it is early. If it is late, the voice waits up to 40 ms for it and no more.

On a bad line pictures come unevenly. They are then shown up to 40 ms later than the voice, just as much as 95 of 100 of them need, so that they move evenly. People notice from about 45 ms on that the picture is behind [9]. On a good line there is no such wait, and the voice is never held up for it.


## 9. How fast to send

The receiver reports the arrival time of each packet. From those the sender knows how long packets take beyond the fastest of the last seconds, which is the time they spend in a queue, and how much really arrives.

- **The queue decides.** We look at the *smallest* delay within the last round trip or 100 ms, as CoDel does [18]. Wi-Fi and mobile networks deliver in bursts, which makes single packets late. Only if even the fastest one waits is there a queue. Then the rate goes to 85 % of what arrives [19].
- **Loss alone isn't congestion.** On a radio link packets get lost without a queue. If the loss stays the same after sending less, it isn't ours, and the rate goes up again.
- **Up again** fast while far from the last limit and slowly near it.
- **The start.** While it rings and in the first second there are short, fast groups of packets. How far apart they arrive tells how much the network can take. So the picture is sharp in the first second and not after ten.
- **A line that becomes slower** looks at first like one that somebody else fills. If sending more doesn't bring more to the other side, the line is slower and the queue is ours, so the rate goes down to what arrives.
- **Next to a download** that fills the queue by itself, sending less doesn't help. After noticing that, the call accepts a longer queue in order to keep its part. The voice then waits as long as everything else in that queue, and no program at the
  ends of a line can change that. Often the queue is in the Wi-Fi, though, and there something can be done. The packets of a call are marked as a video call (AF41 [22]), and phones, computers and most access points send those before downloads. The mark tells somebody who watches the
  network what the steady stream shows anyway.

The ideas are from Google Congestion Control [19], SCReAM [20], NADA [21], BBR and CoDel. The combination and the numbers are ours and come from the simulator.


## 10. The app

The call page follows what people know. The other person fills the screen, your own picture is small and can be moved to any corner, and the buttons fade away after some seconds.
Leaving the page of a video call makes it a small window, also while it still rings, and also while only your own camera is on. It shows the other person's picture, or yours if there is none. The page shrinks into it from where the picture is, their phone sends a smaller picture two seconds later, and your own isn't drawn while nobody sees it. A call that rings is shown over the lock screen, with the name only if notifications may show who wrote.

Section 4 says when the phone rings. Somebody whose conversation you have muted can still call you. The call is then shown without a sound, and they aren't told.

The microphone and the camera are only on during a call, and never before you tapped *Call* or *Answer*. While it rings the other side gets nothing, not even that a picture could be sent.


### What people expect from a call

This is what one is used to from FaceTime, WhatsApp, Signal and the dialer of the phone. *Written* means that it is built and compiles, and that nobody has seen it work yet. *Open* means that nobody has begun.

| | State |
|---|---|
| **Where the sound goes** | |
| Earpiece, loudspeaker | there |
| Wired and USB headphones, Bluetooth headsets, hearing aids, car, watch | written. The choice between them is tested on a computer, and none has been connected to a phone yet |
| A choice by name when there is more than one | written |
| Back to the ear and never to the loudspeaker when headphones go away | written, tested on a computer |
| The buttons of a headset answer, hang up and mute | on Android 14 and later. A short press that hangs up is tried in an emulator, without a headset. The rest is written. Older ones have no way for it that would not get in the way of the phone's own calls |
| **Next to other calls** | |
| An ordinary call during this one | there, tried in an emulator. Ours waits, and goes on when you tap *Go on*. On Android 11 the two don't know of each other |
| A second call of ours, hold and switch | there, tried in an emulator. A third caller is told that you are in a call |
| **During a call** | |
| Mute, seen by both | there. The microphone is really off then, and Android's own sign for it goes out |
| Camera on and off, front and back | there |
| Zoom | written, with two fingers or by tapping the number |
| From voice to video | there, tried in an emulator. Your phone asks whether you want to see the other one's camera, and until then nothing of it is sent. Yours stays off until you turn it on |
| The screen goes dark at the ear | there |
| The volume keys, a small window, rotating | there |
| Buttons in the small window and in the notification | the microphone in the notification is tried in an emulator, the others are written |
| Writing in the chat during a call | there, next to the small window or below a line that leads back to the call |
| Music of other apps stops, and goes on afterward | there |
| **Around a call** | |
| Ringtone and vibration of the phone, Do Not Disturb | there, as Android has them set for this app |
| Silencing with the volume key or the power button | there on Android 14 and later, tried in an emulator. Before that the volume key only does it while the page of the call is in front |
| Declining with a message, calling back from the missed call | there, tried in an emulator |
| Leaving a voice message | there |
| A list of calls | there, under Settings |
| Muted contacts don't ring | there |
| Files don't compete with a call | there between programs. They get four tenths of what the call has found room for, and nearly nothing if the call is going badly. A large file can hold up a message for some seconds |
| A weak connection is shown to both | there |
| Going on after a lost network, from Wi-Fi to mobile data and back | there, and the page says that it is trying |
| **For everybody** | |
| Screen reader, large text, contrast | large text was looked at in pictures. Nobody has made a call with a screen reader |
| **Left out** | |
| Calls in the history of the phone's dialer | other apps can read that history |

On Android 14 and later the app tells the phone that there is a call, as every calling app may. The phone then moves the sound, holds one call for another and knows what the buttons of a headset mean. That needs no question to the person, and nothing about it leaves the phone. A
connected headset, watch or car gets the name that a locked phone may show. The app never asks for access to Bluetooth, since Android tells it the names of what a call can use.


**Which part of Android this is.** There are two ways to tell Android of a call. This app uses the older one, a `ConnectionService` that manages its own calls, which has been there since Android 8. With the newer one, `CallControl` since Android 14, the volume keys do nothing while it rings, because Android takes them for itself and doesn't tell the app. The newer
one is also what Android 17 connects to the phone's own list of calls. With the older one a call is only in that list if the app asks for it, and this one doesn't.

Google's documentation asks calling apps to move to the newer way, and it names no version in which the older one ends. It works on Android 15, where this was tried. If a later Android drops it, two things would show that. Android refuses to register the app or its calls, and then the app moves the sound by itself, as it does below version 14, so a call still works. What is lost then are the buttons of headsets and the
order between this call and an ordinary one. Or the compiler warns that the class is deprecated, and the build stops at every such warning. `try_more.mjs` checks both on an emulator, and it should run once with each new Android before the app is said to work there.


### One session with a real phone

An emulator has no Bluetooth, no ear, no car and no battery. All of that is only known after this list. It takes one phone, a computer with the page from section 12 as the other person, earbuds, and about forty minutes. Steps 1 to 7 are the ones that matter most.

| | Do this | This should happen |
|---|---|---|
| 1 | Connect the earbuds. Call the computer from the phone | The voice is in the earbuds from the first word, and the button for the sound has their name |
| 2 | Put both earbuds into their case | The voice stops in them. It comes out at the phone's ear, not from the loudspeaker, and a line says so |
| 3 | Take them out again | The voice moves back by itself within three seconds |
| 4 | Press the button of an earbud once, as in any other call | It hangs up, or turns the microphone off and the page on the computer shows that. Write down which |
| 5 | Lock the phone and call it from the computer. Press the button of the earbud | It rings in the earbuds or on the phone, and the button answers |
| 6 | During a voice call without earbuds, hold the phone to the ear, then take it away | The screen goes dark at the ear and comes back |
| 7 | Let somebody call the phone in the ordinary way during a call, answer that, then hang it up | The page on the computer says that the call waits. After *Go on* both hear each other again |
| 8 | Play music, take a call, hang up | The music stops and goes on where it was |
| 9 | Turn on the loudspeaker, and listen at the computer while it talks | No echo of its own voice |
| 10 | If the host can be reached from outside: turn off Wi-Fi during a call | The voice is back within three seconds |
| 11 | If there is a car or a wired headset: connect it during a call, and take it off again | As in 1 to 3, and the car shows a call that its buttons can end |

**Then the battery**, on Wi-Fi, without a cable, at half brightness, with nothing else open. A phone on a cable says nothing about it. Each of these takes five minutes in which nobody touches the phone:

| | Do this |
|---|---|
| 12 | A voice call with the phone lying on its face, so that the screen is dark |
| 13 | A video call with both cameras on |
| 14 | A video call with the phone's own camera off |

For a call that is written down picture by picture, open the page with what calls take before it and tap *Write it down*. Then call Ben while he sends the pictures back (`echo|quiet` and `echo|log|PATH`), three minutes each: next to the router, two rooms away, and with 3 % lost (`echo|line|3|0|0`).
Press volume down each time the picture stands still.

At the end open the list of people, tap five times on the line about the version, and tap *Copy*. Below each call, *Copy as one line* gives only what matters of it. That page has the current, the heat and the quality of each call, and says which cameras can make a soft background. 13 less 14 is what the camera takes.


### What a call takes from the battery

What is built to keep it low:

- Camera, encoder, decoder and screen hand pictures to each other in the graphics memory. The processor never touches one.
- The phones take the newest codec that both have in hardware, and one without hardware only if there is no other.
- They send no more lines than the other side shows. A small window gets a small picture, and a phone that shows none gets none.
- The camera makes no more pictures than go out, where it can be told so.
- With power saving on or a warm phone it is 720 lines and 24 pictures a second at most, and with a hot one 540 lines and 15.
- One's own picture in the corner is drawn half as often.
- The screen is off at the ear, and the camera is closed as soon as the call isn't on the screen anymore.
- With voice alone on a line that has little room, two frames go out together, so the radio has more rest.

None of this has been measured on a phone. For that there is a page in the app that nobody finds by accident. On the list of people, tap five times on the line about the version. It shows for each of the last twenty calls the current and the power, the processor time, the
temperature, the sizes and picture rates in both directions, the longest gap between two pictures and how many there were over 100 and over 250 ms, the codecs and whether a chip does them, how long one picture takes, the delays, the step at which the pictures gave way to the voice and how often it changed, what was lost and how much of the voice was made up. It is written every ten seconds, without who it was, and it stays on the phone.

The same page can turn on a record of each picture, for finding out why one stood still: when it was taken, encoded, sent, received, decoded and on the view, why one was left out, and once a second the network, the heat and how long the screen's thread was held up. During such a call the figures stand on the
screen in large letters, and a press on volume down marks the moment at which somebody saw the picture stand still. The files go into the app's folder on the shared storage, where a cable reaches them, and the last ten are kept. They have times, sizes and numbers in them, and nothing about who it is or what
is seen. `CallLog.java` and `calls/src/log.rs` say what each line means. When it is off, nothing of it runs.

`node messages/phone/gaps.mjs FILE BEN` reads that file, and the one that `echo|log` made on the other side if there is one. It follows each picture back from the view to the camera, and says for each gap of 100 ms or more at which of these places it began.

The session above has the steps for measuring.


### Doing something together

*React*, *Play*, *Draw* and the photo of both are built. The others aren't yet. One new button in the call opens all of it. Everything runs on the two phones and goes only over the call, sealed like the voice, and none of it needs a library. They come in this order:

| | How it works | What it costs |
|---|---|---|
| **React** | You tap a heart, balloons, confetti or fireworks, and it rises on both phones. The app has these already, for messages | One small note in the call, and a few seconds of drawing |
| **Play** | The games of the conversation open under two smaller pictures. A move goes over the call as well as through the conversation, so it is there at once. It is the same move with the same number, and whichever comes second is ignored | Less than a call with a full picture, since both pictures are small and the phones then send small ones |
| **Draw** | You draw on the picture of either one, and both see the lines while you draw. They fade after a while | Less than a kilobyte a second while a finger is down |
| **A photo of both** | One asks, and both phones count down and show it. Each camera takes its own picture and sends it to the other. Either can stop it before it is taken, and without the count on both phones none is taken | Two photos of about a megabyte each |
| **Share the screen** | Android asks each time, and a red bar says so for as long as it goes on. Pages that no other app may see stay black, such as the one with the twelve words | About as much as the camera, at ten to fifteen pictures a second |
| **Watch together** | You choose a video from your phone. It goes to the other one as a file, and then each phone plays its own copy, in step. Play and pause count for both | The size of the video once, and the decoder. Films from streaming services can't be shared like this |

For all of them:

- Nothing of it runs while it isn't in use.
- Either of the two can stop it at any time.
- Reactions and drawings are never kept. A photo is only in memory until somebody taps *Save*, and gone if nobody does.

**A soft background** comes only where the camera can do it by itself. The hidden page about calls shows whether a phone can. Elsewhere it takes a trained network of about 400 KB, and Google's own guide gives 33 ms for each picture on a Pixel 6. That is too much for something as light as this is meant to be.

**Later, maybe**: a voice that is changed before it is sent, and a hat or glasses that follow the face where the camera says where it is.

#### How small things travel in a call

This is built, and `calls/src/small.rs` has the numbers. *React* and *Play* need it. *Watch together* and the photo would use it as it is. *Draw* needs more of them to look alive, so it gets an allowance of its own.

A call already has notes: that somebody turned off the microphone, or hung up. They are numbered, sent again until the other side has confirmed them, and read in order. A small thing becomes one more kind of note, with a byte for what it is and its content.

- **Size.** At most 300 bytes. A reaction takes 10. A move in a game is never longer than 240 bytes, and about 40 come around it. What is longer goes only through the conversation.
- **Rate.** At most four a second and 1 KB a second, with room for two seconds at once. At most four may wait for a confirmation, and the next one isn't taken until then. So a note that hangs up or turns off the microphone never waits behind more than four of them, and never finds the row full. A voice call takes about 62 kbit/s with everything around it. This adds 8 at most, and is counted with the rest that the call sends.
- **Drawing.** Ten a second of at most 100 bytes while a finger is down, and at most ten unconfirmed. When a line gets bad, the drawing gives way first, then the picture, and the voice last. With a queue of more than 100 ms, or while the other side says that the voice arrives badly, it is three a second with fewer points in each line. What can't be sent within a second is left out.
- **What arrives is counted as well**, since a changed program could send any amount. The receiver allows twice as much and throws away the rest without a word. The call goes on. It never shows more than three reactions at once.
- **What a drawing is.** One byte for whose picture it is (0 the sender's, 1 the receiver's), one for the line, one for the color (0 white, 1 yellow, 2 red, 3 green, 4 blue), and up to 24 points of two numbers with two bytes each. A point is where it lies across and down in the picture as it was sent, upright and not mirrored, so it is at the same place on both phones. The phone keeps at most 64 lines and 4,000 points, and nothing of them after they have faded. A drawing of three bytes has no points and says in the place of the color what became of a line: 253 that it has ended, 254 that the sender takes it back, 255 that the sender takes back all of theirs. Each phone takes away only what the sender drew. These are never thinned, count as one thing and no bytes, and are tried until they have gone, since a lost one would leave the two pictures different.
- **A note that is lost.** Notes are read in order, and one that comes before its turn isn't kept. With drawings ten a second, one lost note would hold up all after it again and again, also that somebody hung up. So as long as a small thing waits to be confirmed, all that wait are sent again together, in one packet if they fit, when the oldest is due and as soon as there is something else to say.
- **Age.** A reaction carries the second of the call in which it was made. After a gap in the network it is thrown away if it is older than three seconds. A move has no age, since it is right at any time.
- **What the host sees.** It can't read any of it. In a call with voice alone, a packet that is longer than the others would show that something was tapped. So a reaction is filled up to the size of a small note, and a move to 300 bytes. That a game is being played can still be guessed from that.

**A move takes both ways.** The board takes whichever copy comes first, and the game already knows a move that it has. The conversation itself only counts the copy that came through the lane, so nothing changes about its order, its confirmations or what a replaced phone gets. If the call ends in the middle of a move, nothing is missing. If a move comes over the call for a game that the phone doesn't know yet, it is ignored, and the other copy brings it. *Play* opens the games in the app, with both pictures small at the top, and the call goes on.

- **If the copy in the conversation is late or never comes**, the move that came over the call counts. The receiving phone writes it down with the game before it shows it, so the board is the same after a new start. The sending phone writes its move down before it goes out on either way, and its copy for the conversation stays in the row until it is confirmed.
  If that phone dies right after the move and starts again, it sends the copy again, and the other one finds that it has the move already. If the phone never comes back, whoever replaces it asks for the moves of open games, as today.
- **If the two copies differ**, only a changed program can have done it. The move that came first stays on the board of the phone that got both. A game treats a second, different move with the same number as a sign that the two sides are apart, and both phones then exchange all moves. It is ended as one that couldn't be finished only once one of the two has had a new phone. Before that, a row that can't be proven is ignored, and the two boards can stay different.

**If the other app is older.** A program ignores a kind of note that it doesn't know, and confirms it all the same, so nothing breaks and the call goes on. That is how the notes work today. But the sender would believe that the balloons rose on both phones. So each side says at the beginning of a call which small things it knows. That goes sealed inside the call, like everything else. The list has at most 32 bytes, one for each kind. What a phone doesn't know in it is ignored, and so is all beyond the 32. An older app
says nothing, and then:

- The button for *React* isn't there, and where it would be it says "Ben's app is too old for reactions."
- *Play* works. Moves go only through the conversation, and each takes some seconds, as it does without a call.
- It is the same for whatever comes later, until both say that they know it.


**A photo of both, on the wire.** What the two say about it is small thing 4. Its first byte says what, its second the round, a new one for each question. Numbers have the high byte first.

| First byte | What | After the round |
|---|---|---|
| 1 | Ask | |
| 2 | Yes | The second of the call at which the count begins, 2 bytes |
| 3 | Stop, or no | |
| 4 | The count has been on this screen | |
| 5 | A photo comes | Its size, 4 bytes, and its SHA-256 |
| 6 | It is here | |
| 7 | These are missing | How many ranges, 1 byte, then for each the first chunk and how many, 2 bytes each |

The photo itself goes in parts of number 10, each in a packet of its own: the round, which chunk (2 bytes), the length (2 bytes) and the bytes. Every chunk has 1024 bytes and the last one the rest, and a photo has at most 2 MB. Sound and picture go first, the chunks get at most a quarter of what the call has room for, and none go while a queue stands.

- Nothing is taken unless both have shown the count, and no memory is taken for theirs unless the person here has said yes.
- There is one photo at a time. What doesn't fit its round, its size or its chunks is ignored.
- The one who waits asks for what is missing at most once a second, and gives up after 10 questions. Nothing new for 20 seconds, a stop, a hold or the end of the call drops all of it.
- What comes is looked at for its size before it is decoded, and nothing of either photo is written anywhere until somebody taps *Save*.

**What has to be shown by tests before this is used:**

1. A move that only came over the call is on both boards, also after both programs have started again, and it is there once when its copy comes later.
2. Two different copies of a move never leave two different boards that both look fine.
3. A list with unknown kinds, and one of any length, changes nothing but what both sides know.
4. How long it takes until the other side notices that somebody hung up, with the row full of drawings and 5 % of the packets lost. It is measured in the simulator.

**What test 4 gave,** with 300 calls each and drawings from both sides ten times a second, in milliseconds:

| One way | | In the middle | 95 of 100 | 99 of 100 | Longest |
|---|---|---|---|---|---|
| 40 ms | without drawings | 52 | 186 | 193 | 325 |
| | with drawings | 52 | 188 | 192 | 195 |
| 200 ms | without drawings | 208 | 823 | 830 | 1,447 |
| | with drawings | 209 | 823 | 828 | 1,451 |

The 95th of 100 sits where the 5 lost of 100 begin, so it falls on one side or the other by chance. Over 1,000 calls, 4 to 6 in 100 were late, with drawings and without. Before the notes that wait were sent together, the middle was 185 ms with drawings and 51 ms without.


**Left out: reactions by gesture.** Finding hands in a picture takes a network of several megabytes that runs all the time. In FaceTime they also go off when nobody meant them to, and people who use it for serious talks ask how to turn them off.


## 11. What can't be done

- The host can refuse to connect calls, delay them or cut them off.
- The host and whoever watches the networks learn that there is a call (section 6). Only constant traffic between everybody could hide that, and phones can't afford it.
- A hacked phone hears and sees everything.
- The other person can record the call.
- Some phones can't be reached at all times. Section 4 says which.
- Behind two networks that give every connection another port, the direct way doesn't work and the call stays on the server.


## 12. What is built and measured

| Part | State |
|---|---|
| The transport, the meeting point in the host, ringing through the lane | built, tested without a phone |
| Calls between two programs and the page for a computer | built, tried on one computer with sound and pictures that the page makes itself |
| The app: call page, camera, codecs, ringing, small window | built, tried in an emulator, and for a few calls on one phone |
| Ringing while the phone sleeps, asking for what it needs, the call for trying | built, tried in an emulator, not on a real phone that slept |
| Messages over the same bell | built, tried between programs and in an emulator that slept. Not tried on a phone that slept |
| A second call, waiting and changing between two, room for calls beside files | the calls are tried between three programs and in an emulator, the room beside files between programs |
| Ordinary calls beside ours, silencing with the volume key, declining with a message, calling back, the list of calls | built, tried in an emulator with Android 15 |
| Headphones, headsets, cars, everything that section 10 calls *written* | built, not tried |
| The page with what a call takes, fewer pictures when the phone is warm | built, not tried |
| The pictures give way when the phone has too much to do | built, tried in the simulator and in an emulator, which is too slow when the laptop is busy and got to step 5. Not seen on a phone |
| The page for a computer finds out by itself which size it manages | built. Tried with headless Brave on a laptop without video hardware that was busy with other work. With one page and somebody who sends its pictures back, 23 to 29 pictures a second, longest gap 224 ms. With two pages at once and three to five times as many programs waiting as there are processors, 14 a second at 180 lines, and gaps of up to 0.5 s |
| A part of the phone fails and begins again | built, tried in an emulator with failures made on purpose. Not seen on a phone |
| Somebody who only sends back what comes | built, tried between two programs and with the emulator |
| Doing something together | React, Play, Draw and the photo of both built, tried in the simulator or between two test phones in memory, and in an emulator. The rest is designed |
| Going directly | built, tried in the simulator only |
| Going over the protected connection where UDP is blocked | built, tried between two programs |

**The numbers below are from a simulator.** It has two phones, a host, and lines with a rate, a delay, losses and a queue of 300 ms. The camera, the codecs, the microphone and the speaker aren't in it. We count 35 ms for all that a phone adds to the voice, which is a guess until somebody
measures it. `cargo test -p suite-calls --test network -- --nocapture` prints all of it.

**The app's encoder uses no layers,** which would mean pictures that can get lost without harm to the next ones. So every picture builds on the one before it, and the figures here are without them too. With layers they are no better, and worse with losses, since the pictures that nobody builds on get less repair.
What the simulator doesn't have is a screen that shows a picture later than it was told, a camera that is slow in the dark, and an encoder that needs time for another size. So the rows about pictures show what the network does to them and nothing about the phone.

| | Goal | What came out |
|---|---|---|
| 1 | Voice in less than 150 ms on a 40 ms network | 121 ms, and 132 ms with video at 5 Mbit/s. At 1 Mbit/s with video it is 169 ms, which misses it |
| 2 | Less than 1 % made up at 10 % loss | 0.03 % in a voice call, 0.24 % with video. If the losses come in pairs it is 3.3 %, which misses it |
| 3 | Sound and picture together | always within the limits in the simulator, apart from one part in a hundred next to a download |
| 4 | No freeze of 200 ms at 5 % loss | none in a minute at 1 %, 5 % and 10 %, with a longest gap of 157 ms. Two of up to 247 ms at 5 % if the losses come in rows, which misses it |
| 5 | Normal delay 2 seconds after the network fell to a sixth | after about 1 second. In that second some 600 ms of the voice are made up and the picture stands still for 0.65 s |
| 6 | 720p within a second | the first picture after about half a second, with 1080 lines at 5 Mbit/s |
| 7 | 75 % of the network used with less than 50 ms of queue | 78 to 93 %, and 6 to 14 ms on average. At 300 kbit/s it is 38 ms |
| 8 | Less than half a second lost in another network | 50 ms |
| 9 | 65 and 32 kbit/s for the voice | 62 and 31 kbit/s |
| 10 | Rings within a second | after 10 to 45 ms between two programs on one computer. A phone in a pocket isn't measured |

**Next to a download** in the same queue the voice took 368 to 383 ms, of which about 230 ms were the queue. That part can't be avoided from the ends of the line. If the line lets marked packets go first, as Wi-Fi can, it is 118 ms, the same as without the download.

**When the direct way breaks,** about 220 ms of the voice are made up, and the picture stands still for half a second. The picture then goes on with 720 lines.

**On slow lines,** with 60 ms of delay, 80 s of a video call for each of three seeds.

| Line | Voice made up | Pictures a second | Longest time without a picture or a word about it |
|---|---|---|---|
| 160 kbit/s | 0.5 to 0.6 % | 10 to 12 | 0.7 s |
| 130 kbit/s | 1.4 to 1.9 % | 8 | 1.0 s |
| 110 kbit/s | 1.4 to 3.1 % | 4 to 6 | 1.5 s |
| 100 kbit/s | 1.1 to 1.3 % | 5 twice, and once hardly any, since the other side was told that none comes | 2.0 s |

Before, the voice sent copies of itself for losses that it had caused itself, and at 130 kbit/s there was no picture for up to 21 s.

**When a part of the phone fails,** in the emulator. `messages/phone/try_faults.mjs` makes it fail, with a switch that only the build for the emulator has. The other person sends the pictures back.

| What fails | What came out |
|---|---|
| The encoder can't be made, once | made again after 0.5 s |
| It can't be made three times | the next one is there 2 s after the first failure |
| It takes pictures and gives none | noticed after 1.5 s, and a new one 0.2 s later |
| A drawing for the encoder doesn't get in | a new encoder after 0.2 s |
| The decoder can't begin with a whole picture, twice | asked again after 1 s, and it went on |
| The decoder begins a second late | it isn't ended for that, and the longest gap in the picture was 0.3 s |

An encoder that lets the camera's thread stand still in the middle of a drawing wasn't seen, since the watch was faster than the queue was full. So that it goes on after that is only what the code says.

**Compared with the usual means** in the same simulator: without copies of the voice 5.2 % of it is made up at 5 % loss instead of 0.6 %. If only new whole pictures repair a loss, there is hardly more than one picture a second instead of 30. A rate control like the one most
programs use falls to 450 kbit/s at 5 % loss on a line for 3 Mbit/s, where ours uses 2.6 Mbit/s. On a steady line without loss it has the smaller delay, 121 ms instead of 159.

**In two browsers** on one laptop with 8 processors, which was busy with other work at the same time. The load is how many things wanted to run at once.

| Load | Voice, from one page to the other | Made up | Picture | Pictures a second, 540 lines |
|---|---|---|---|---|
| 5 to 7 | 176 to 183 ms | 0.3 % | 161 to 168 ms | 29 |
| 11 to 19 | 366 to 381 ms | 0.3 % and less | 335 to 342 ms | 22 |
| 28 | 461 to 484 ms | 0.7 % and less | 461 to 489 ms | 13 |
| 36 to 43 | it broke down, about a third was played | | 761 to 875 ms | 9 |

The pictures were encoded and decoded by the processor. The first row is from a later version than the others. The page can now keep more sound ready than in the two lower rows, and that wasn't tried at such a load again.

**The app in an emulator,** with 4 virtual processors on the same busy laptop, and a browser as the other person. `messages/phone/try_calls.mjs` goes through calls in both directions, the locked phone, the small window, a turned screen, dark pages, large text, refused permissions and an app that is
killed in the middle of a call.

| | Load of the laptop | What came out |
|---|---|---|
| Voice call | 13 to 16 | 50 packets with voice a second, 0.3 to 0.9 % made up, in three runs |
| Video call | 17 to 22 | 4 to 5 pictures a second, 61 to 70 % of the voice made up, in three runs |
| The screen of a locked phone goes on, without a code to unlock it | not noted at that moment | 0.8 to 1.0 s after the other one called |
| The other side notices that the app was killed | not noted at that moment | after 20 s |

**With the step back up as it is now,** the same script ran four more times at a load of 9 to 31. The app's own picture was given up 7 to 14 s after the call began. It came back small after 3 to 7 s and stayed for 10 to 18 s, and later tries lasted 3 to 8 s. Before, each try ended after 1 to 2 s. While the pictures gave way, up to all of the voice that the app played was made up. From the first try on it was 0 to 1 %.

The emulator has no chip for video, so its processors encode, decode and draw everything and can't keep up. The app then takes fewer pictures, which isn't enough there. So the row for video says nothing good or bad about a phone, and it is the first thing to measure on a real one.

**Two versions by turns,** a minute of video each on the same emulator, to see whether a change in the camera or the load of the laptop made the picture slow. Newer means with headsets and the small own picture drawn half as often, and the last one also gives the pictures up for the voice.

| Version | Load | Pictures a second | Voice made up | The app's time for a picture |
|---|---|---|---|---|
| older | 34.5, 29.3, 31.1 | 1.02, 0.82, 1.53 | 92, 91, 88 % | 261, 308, 229 ms |
| newer | 35.4, 24.3 | 0.95, 2.21 | 93, 83 % | 319, 226 ms |
| with giving way | 33.3 | none, it was given up | 32 % | |

The newer one isn't slower than the older one in the middle, and the spread within each is larger than what lies between them. Two more of its rounds were lost before the call began. With giving way three times as many packets with voice went out, 41 a second instead of 12 to 15.

**On a real phone.** A Pixel 10 Pro and a browser on a laptop have called each other over the Wi-Fi of a home, with voice and with video, through a host on the laptop. Both kinds worked, and the picture was smooth to the eye. It shows that the camera, the codecs, the microphone and the speaker of this
phone work with the app. It doesn't show more than that. It was one phone in one Wi-Fi on one occasion, nothing was measured, and it wasn't asleep.

A second video call with the same phone and the same version, with the browser on the busy laptop as the other side, had many freezes, and a good voice. Which side caused them isn't known. The laptop encoded and decoded on its processor while other programs used it, so that is the
first suspect, but the app didn't count gaps then.

**To tell the two sides apart** there is somebody who only sends back what comes. In the terminal of `allodial-messages person`, the line `echo|quiet` answers each video call and returns every picture as it is, without decoding it. The phone then sees itself with everything that a call has except the
codecs of another device, and that takes next to no processor time. `echo|voice` returns the voice too, which needs headphones, and a third part, `h264`, `hevc` or `av1`, chooses the codec. `echo|line|3|2000|0` makes the line worse in both directions, here with 3 % lost and room for 2 Mbit/s, or holds everything for so many milliseconds. `echo|log|PATH` writes down each picture and packet. At the end the program writes how many pictures came whole and how even they were. If the phone's
page shows gaps that the program doesn't have, they arise on the way back or on the screen. If both have them, they arise in the camera, the encoder or on the way there.

**A phone that sleeps, in the emulator.** `messages/phone/try_sleep.mjs` puts Android 15 into its deepest sleep by command, which takes the network from ordinary apps and holds back their alarms, and then lets somebody call. The time is from the start of the call until the caller sees *Ringing*. The host was on
the same laptop, so a real network adds its own delay.

| | What came out |
|---|---|
| Asleep, also as an app that is hardly used, with battery saver or with data saver | rings after 0.1 to 0.7 s |
| All connections went dead without a word | noticed after 112 to 115 s, as the app was still learning and waited 100 s at most. The next call rang |
| From Wi-Fi to mobile data and back | rings |
| No network | the caller is told after 45 s, and the missed call is shown 0.3 to 0.8 s after the network was back. Once it took 28 s |
| The host was gone for 20 s | connected again after 8 s |
| The app was ended by the system, updated, or the phone was restarted | it runs again by itself, and rings |
| Ten quiet minutes | the phone still slept, the app kept it awake five times for 33 s in all, and the call after that rang |
| Without the permission for notifications | the caller never sees *Ringing* |
| A message to a phone that sleeps | shown after 0.2 s and less, four times |
| A call right after one that was silenced and still rang | rings, five times. Before, it was shown without a sound, and the caller wasn't told that it rings |

The processor of an emulator never stops, though. Whether a packet wakes a certain phone, how long that takes, and what a night costs has to be measured on a phone.

**Nobody has measured or tried yet** whether there is an echo, how warm the phone gets, what it does to the battery, how the codecs of other phones behave, how a phone rings after a night in a pocket, and how it does in bad Wi-Fi and in mobile networks. There is no comparison with FaceTime or Signal on the same
network, so we don't say that it is as good.

**Known weaknesses.** If the app is open when a call comes in, Android shows its own notification on top of the call page for as long as it rings. The page on a computer adds more delay than the app should. Files give way to a call, but a large one can hold up a message for some seconds. If the app was just reading messages when the network went away, the note about a missed call came up to 40 s after the network was back. It now tries again at once, which hasn't been measured yet.

**A connection that dies while the app reads messages.** The check of the connection that rings waited until the reading was over, which can take most of a minute, and until then no call rang. Both run beside each other now. Only one thread opens that connection and decides why it ended, and the others can only cut it. Tests between programs show that the check neither cuts a connection that has just rung nor blames a new network for the silence of the one before. That a call rings during the reading hasn't been shown yet. An emulator hides the fault, since its processor never stops and the connection then gives itself up before the alarm. `try_sleep.mjs` therefore tells the app to act as if the processor stood still, which only a build for the emulator can do.


## Sources

1. Apple, Platform Security, *FaceTime security*, support.apple.com/guide/security/facetime-security-seca331c55cd/web
2. Yu, Xu, Liu and Liu, *"Can you SEE me now?" A Measurement Study of Mobile Video Calls*, INFOCOM 2014
3. Apple, *Explore low-latency video encoding with VideoToolbox*, WWDC 2021, session 10158. It doesn't mention FaceTime
4. github.com/signalapp/Signal-iOS, issues 5560 and 6054, read in December 2026. They are what single people wrote, and not measurements
5. github.com/signalapp/ringrtc, `DataMode::max_bitrate` in `src/rust/src/common/mod.rs`, read in December 2026
6. github.com/signalapp/ringrtc, commit c57cb490 of 11 November 2026
7. github.com/signalapp/Signal-Android, issue 7733
8. ITU-T G.114 (05/2003). It also says that 400 ms should not be exceeded
9. ITU-R BT.1359-1 (1998), the thresholds at which people detect it
10. RFC 9001, section 5.4
11. Android developers, *Optimize for Doze and App Standby*, with the table of acceptable use cases
12. Wright, Ballard, Monrose and Masson, *Language Identification of Encrypted VoIP Traffic*, USENIX Security 2007
13. White, Matthews, Snow and Monrose, *Phonotactic Reconstruction of Encrypted VoIP Conversations*, IEEE S&P 2011
14. RFC 6562, *Guidelines for the Use of Variable Bit Rate Audio with Secure RTP*
15. RFC 6716
16. RFC 8681, *Sliding Window Random Linear Code Forward Erasure Correction Schemes for FECFRAME*
17. Rudow and others, *Tambur: Efficient loss recovery for videoconferencing via streaming codes*, NSDI 2023. In calls recorded at Microsoft Teams, losses came in bursts, and codes over several pictures repaired 26 % more with 35 % less
18. RFC 8289
19. Carlucci and others, *Analysis and Design of the Google Congestion Control for WebRTC*, MMSys 2016, and draft-ietf-rmcat-gcc-02
20. RFC 8298
21. RFC 8698
22. RFC 4594 names the marks, and RFC 8325 says what Wi-Fi does with them
23. github.com/signalapp/Signal-Android, issue 11023, an answer by a developer in 2021
24. github.com/signalapp/Signal-Android, issue 13613, with answers by a developer in 2024
25. github.com/signalapp/Signal-Android, issue 7638
26. github.com/signalapp/Signal-Android, issue 13512
27. github.com/signalapp/Signal-Android, issue 11972
28. dontkillmyapp.com, read in December 2026
29. Wang, Qian, Xu, Mao and Zhang, *An Untold Story of Middleboxes in Cellular Networks*, SIGCOMM 2011, table 5
30. Firebase, *Set and manage Android message priority*, and Android developers, *Power management resource limits*
31. Firebase, *Privacy and Security in Firebase*, firebase.google.com/support/privacy, read in December 2026
32. Wyden, letter to the US Attorney General of 6 December 2023, and the press release with it on wyden.senate.gov
33. Narayanan and others, *A Variegated Look at 5G in the Wild: Performance, Power, and QoE Implications*, SIGCOMM 2021, tables 2 and 7
34. Huang and others, *A Close Examination of Performance and Power Characteristics of 4G LTE Networks*, MobiSys 2012
35. Statista, *WhatsApp messages sent per day*, for the third quarter of 2020
