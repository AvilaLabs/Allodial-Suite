# Allodial Messages

This is the design of the messenger. Section 13 says what is built and how it was tested. Nobody outside the project has reviewed it. It uses
the host of [STORAGE.md](STORAGE.md) as it is.


## 1. What it is for

Two people write to each other from their phones. The design starts from a phone that somebody has already broken into, since that is the
part most likely to fail. So the phone holds what it needs from day to day, and a signing device that works with
[Allodial Key](https://github.com/AvilaLabs/Allodial-Key) holds what must not be lost with it. You take the device out for three things.

- To prove that it is really you, when the other person asks.
- To tell your contacts that you have a new phone.
- To open old messages.

There is no account, no phone number and no list of users. One person has one phone at a time in this version. A second computer and
payments aren't built, and section 12 says what room is left for them. Groups have [a document of their own](GROUPS.md).

**What the host sees of your writing depends on a setting.** *Receive messages* is on *Right away* when you begin. The server then sees when you write to somebody,
but not to whom or what. With *Now and then* it doesn't see when you write. Messages wait up to a quarter of an hour then while a phone sleeps. Wherever this
document says that the host can't tell whether somebody writes, it means *Now and then*. Section 6 has the details.


## 2. The keys

All of them come from Allodial Key's tree, and none of this needs a change to its firmware. Messages has a wallet number of its own in that
tree, 67726584 ("CHAT" in ASCII decimal), so its keys have nothing to do with the ones for your accounts. The device gives the phone
these things when you set it up, and you approve each.

| What | The device calls it | The phone can |
|---|---|---|
| The watch-only keys of Messages, Pay and Drive | `authority_get_watchonly` | work out the public half of your owner keys for each contact |
| The everyday branch, generation g | `authority_get_everyday` | act as you, until it is replaced |
| The everyday branch of wallet 83696576 ("SEAL") | `authority_get_everyday` | seal old messages. It keeps the public half and forgets the rest |

Every contact has a *context*, which is a name such as `chat/ana/k7q2m4xa`. The last part is random. The tree gives an owner key and an
everyday key for each context, and the contact is told those and nothing else. Right after you have added each other, both programs send
their owner keys for this contact, in Messages, Pay and Drive, with the hash-based half of each. So the other two programs can know the same
person without another meeting. A program keeps the list it got first. If it ever hears of another one, it says so on the contact's page. The everyday keys come by hardened steps, and the owner
keys can only be connected with the watch-only key. So two of your contacts can't tell from their keys that they know the same person. They
can from the name you go by, if you use the same one.

The device shows the context each time it signs. The contact is told the context too, since they need it to check a signature. So they see
what you called them in it. Everything else that you change later, such as the name you see in the list, stays on your phone.


## 3. Adding somebody

You make an invitation and give it to the other person. It is a code to scan or 186 letters to send. It holds a random secret of 16 bytes, a
one-time key, your everyday key for them, 16 bytes that commit you to a number you show later, and 8 bytes that tell which server you use. If the other
person uses another one, their program says so before anything is sent. It also says which program the invitation is for, and which version. Nothing is stored at the host for it. The
other program answers with a block that looks like any other. The letters are written as Bech32m (BIP350), so a typing mistake is noticed.

The exchange is the pattern IX of the Noise framework, with the secret mixed in first (psk0 there). It uses secp256k1 where Noise has
X25519, HMAC-SHA512 cut in two halves as in BIP32 where Noise has HKDF, and ChaCha20-Poly1305. The one who invites sends a one-time key and
their everyday key. The one who answers sends the same, and three shared secrets come out of it. Whoever can work out all of them has the
private keys, so no signature is needed, and nobody can show the exchange to others as proof.

**If you meet,** one phone shows the code and the other scans it. Then the other shows one and the first scans that. The secret has never
been on the internet. It goes into every key from then on, so somebody who recorded everything and breaks the curve years later still
can't read it. The second code is made from a random number that is also in the sealed answer, and from the invitation that was answered. So it
tells the first phone that the answer came from the person in the room, and that nobody gave them another invitation on the way.

**If you send the letters,** somebody may see them on the way.

- They can answer before your friend does. An invitation works once, so your friend is then told that it was used. If two answers
  come, you are told that too.
- If they can also change what your friend gets, they can stand in the middle and pass everything on. So both programs show the same four
  words, and you compare them by voice. If somebody is in the middle the words differ, except by a chance of one in 17 million million for each try.
  They can be this short because the one who invites has committed to a random number in the invitation. It is told only after the
  other side has spoken in the new conversation, and from then on no other answer is taken. So nobody in the middle can try keys until the
  words fit. ZRTP and Bluetooth do the same (Vaudenay, 2005).

An invitation is good for 14 days.

Sent through another app, an invitation is a link. Whoever has the app gets into it with one tap. Whoever doesn't sees a page that says where to get it
([messages/invite](../messages/invite)), and taps the link again afterwards. The invitation stands behind the `#`, which a browser never sends, so whoever
runs the page doesn't get it with the request, only the address and the kind of browser of the one who opens it. They could still change the page so that it
gives the invitation away. The four words show that somebody came in between, as they do when a message is read on its way. Once the page names the app in its
`assetlinks.json`, Android opens the app without going through the page.

The link also holds the name of the one who invites. Nobody has proven that name, so the app only suggests it, and nothing is answered until you agree. A link
leaves out our own server, because the app knows it, and names any other one. A build without the address of the page sends the letters, as before.


## 4. Prove it

Somebody calls and sounds like Ben. Or Ben's phone writes that he has a new account number. You tap *Check that it's really Ben*, and say what it is about.

1. Your program makes a random code of 60 bits and sends the question.
2. Ben's phone shows it, and passes it to his device if he agrees. The device shows the context, which has the name Ben gave you, and
   this text.

       chat/ana/3sz27b3v
       Prove that it is you. About: "the new account number". Code 5AAQ-E3WQ-9RLB

3. Ben approves it on the device. The device signs the text with his owner key for you (`authority_sign`), and the signature comes back
   in the conversation.
4. Your program writes the same text itself and checks the signature against the owner key you have for Ben.

The app then says that it's really Ben, if you scanned his code or compared the four words before. Otherwise nobody has checked whose key it is. So it only
says that Ben's key confirmed it, and advises you to compare the words.

If Ben's phone is hacked, it can hide the question or refuse in his name. If it shows the device any other text, the signature doesn't fit.
It can't ask in the name of somebody else either, because the signature only counts under your context. A copied voice has no
device. A refusal isn't signed, and your phone says so.

The signature can be shown to others, unlike the messages. Whoever has it can prove that Ben's key approved this text.

These things it does not do.

- **If your own phone is hacked,** it can say that Ben proved it when he didn't.
- **If Ben's phone was already hacked when you added him,** it may have given you a key that isn't his device's. The device can't show its
  key in a form that two people can compare. Section 11 has the change that this needs.
- **A person can be talked into approving.** That is why the device shows who asks and what about.
- It only uses the BIP340 signature. Allodial Key makes a hash-based one with it for the time when the curve is broken, which is 17 KB
  and would take minutes at the pace of section 6. A question is answered now, so a computer that breaks the curve later is no use against it.

The device shows only plain ASCII. The question is limited to that, and a name in other letters is spelled as closely as possible.


## 5. The conversation

The messages go through the Double Ratchet with sealed headers, as Signal published it (Perrin and Marlinspike, 2016), on secp256k1 and with
HMAC-SHA512. Each message has a key of its own that is erased after use. With each answer both sides mix in a fresh shared secret.

- Somebody who takes the phone can't read earlier messages from what the host recorded. They can read what is still on the phone.
- Somebody who copied the keys and then lost their way into the phone can read on until both people have written once more. That is if they only
  listen. Until then they can also write to you in the name of the other person, as the Double Ratchet doesn't stop that.
- With the everyday key they can act as you, until you replace the phone. They can't be one of your contacts to you with it. They can say hello in a
  contact's name, which holds up that conversation for some hours, and that contact's phone then says that somebody else used its key.

Three things differ from the published version. The key of each block also depends on 24 random bytes in the block. If an old copy of the
program's notes is put back, the same message key could be used for two messages, and this keeps them apart. And there is a tag
in front of each block, made from the header key and the number of the message, so the reader can look it up and doesn't have to try every key.
The third is the beginning. The first shared secret of a session also takes the known key of the one who began it, and the other one speaks
first. Otherwise somebody with a copy of your keys could begin a session with you in anybody's name.

**Order and loss.** Between two phones there is one row of bytes in each direction, cut into records, and each block says where its
bytes belong. The receiver says up to where it has them, after it has written them down, and also up to where it has read what the host has. If a
block should have been seen by then and wasn't, its bytes are sent again in a new block. The confirmation also has a hash of all
records so far, so that one meant for a lost copy of the notes doesn't count for something else. A message is taken once, whatever the
host repeats. Both sides sort by a counter that goes up with everything they have seen (Lamport, 1978), so both show the same order. The
counter starts from the time at the host, so that it goes on after an old copy of the notes was put back. A host whose clock is more than a day
off is refused.

**What you see** under a message is one of three things. It is on its way. It is at the host, which means that your phone read it back from there. Or
it arrived, which means that the other phone has written it down. It doesn't say whether the person has looked at it.

**Photos, videos and files** go with the message that you are writing. You choose up to 20 of them, look at them over the field, take some out again, and
write to them. Nothing leaves the phone before you tap Send. Until then they are kept with the draft, sealed like the messages, and they are still there if the
app was closed in between. The words belong to the last of them and arrive in one bubble with it. A version of the app from before this shows a photo with words
as a message that it can't read, so both phones need the new one.

**Changing a message.** For an hour you can give a text other words, up to ten times. The words of a photo or a file change in the same way, and you can add
some later or take them away. For a day you can unsend a text, a picture or a file. The other
phone puts the new text in place and keeps what it said before, so nobody can change what you agreed to without you seeing it. What is
unsent is erased on both phones, and a line says that something was there. The other person may have seen it before. The time is counted by the clock of the messages.
Erasing works because the other program goes along with it, so it doesn't help against somebody whose program keeps everything.

**Your name and picture** are in the settings. Your contacts get both when you save them, and a new contact as soon as you are connected. The picture has at most 6 KB, and the newest one counts. It makes no
line in the conversation, no sound and no unread mark. Whatever your contact chose for you themselves, a name, a picture or a letter, stays on their phone. If you call yourself something else, your page there says so. A
version of the app from before this shows a line that asks for an update. After a move to a new phone your name is still there, and you choose the picture again, since the address book has no room for it.

**The app lock** asks for your fingerprint or screen lock when you come back after a minute. It is off at first. It hides the app from somebody who holds your unlocked
phone, and doesn't seal anything beyond what section 7 says. Screenshots are allowed unless you turn them off. Pages with the words of a key can't be captured in any
case, and neither can the field for a code or an invitation at the first start.

**The keyboard** is part of the app and there from the first tap, with nothing to install or switch on. It is the one from [Allodial Keyboard](KEYBOARD.md), and it stands
in the window of the app. As long as you use it, your phone's keyboard gets no connection to the fields and doesn't see what you write. Android's own check of the spelling is
off there too, because it hands the words to another app. What the keyboard learns lies in the storage of Messages, sealed as described there. You can look at it, switch it off
and delete it in the settings. It learns nothing in a conversation with disappearing messages, in the search, or in fields for codes. The words of a key have
their own letters as before.

You can go back to your phone's keyboard in the settings under "Keyboard", or for once by holding the comma. That is also how you get to voice typing and GIFs, which ours
doesn't have. If your phone isn't in English, or a screen reader is on, the phone's keyboard is the one you begin with. You can use ours in other apps too. The first
start offers it at its end, after a page to try it on where nothing is learned, and the settings show which keyboard your phone types with. Android asks you before it
allows that. Messages can use the internet, though, and the separate app Allodial Keyboard can't, so that one is the safer choice there.

**Voice messages** begin when you tap the microphone, and you can listen to one before you send it. Or hold it while you speak, and let go to send. The app asks for the
microphone the first time, and Android shows when it is in use. The sound goes to the host in the same way as a picture (section 6).

**Links** are never fetched to show what is behind them, since that would tell the other end that you got the message. Tapping one shows the
whole address first.

**What only your phone knows.** The pictures you give people, a name that you change later, who is pinned or muted, and drafts with what is attached to them are in the
sealed notes on the phone and go nowhere else. Searching happens on the phone too, and what you look for isn't kept.

**Note to self** is a conversation with yourself. You find it under the plus, and in the list once there is something in it. It takes text, photos, videos, voice
messages and files. None of it goes to the host. There are no keys for it and no session, so the program has nothing to send it with, and it isn't in the address book of
section 8. The program asks the host for the same things whether you write notes or not. So it also works without a network, and before you have added anybody. Photos and files
are kept whole on the phone, sealed like the messages, and the hidden data comes out of pictures as section 6 says. You can change a note at any time, and the
first version stays with the last ten. Notes can disappear, and old ones are sealed as in section 7. If you lose the phone, the notes are gone, and the
words of your key don't bring them back. The app says that when you open them for the first time.

**A copied phone.** If an old copy of the notes is put back, or a second copy runs somewhere, the program sees blocks at the host that carry its own tags and
that it didn't write. If this happens while it catches up, it begins a new session, and the last one to do so counts. If it happens later, it stops
writing and says that somebody else is using your key. The phone of the contact knows those tags as well, so it could cause the same. If the host hides those blocks, nothing is confirmed any more, and after some hours without a
confirmation the program begins a new session by itself. Both sides count what they took in each direction, so messages that went to the
other copy are shown as missing and not left out silently.

**Disappearing messages** are deleted by both programs some time after they arrived. That tidies up between people who
both want it. It doesn't stop the other person from taking a picture, or using a program that keeps them. A phone that is off deletes when it is next switched on.

Deleting a message for yourself removes it from your phone only. Flash storage may keep the old bytes for a while. They are sealed with a key in
Android's key store, and a hacked phone can use that.


## 6. The host

**One lane for everybody.** While the program runs it sends a block of 1 KB again and again, whether or not there is something to say. If there isn't,
the block is random bytes, and a real one looks the same. The time between two is drawn at random around a mean, ten seconds in real use, as in Loopix (Piotrowska and
others, 2017). So the moment of a block says nothing, and neither do two blocks together.

All programs on a host write into the same lane, and there is one for each day. It belongs to nobody. The host keeps it apart from the lanes of Drive, which each
have a writer, so nobody can take it for themselves by being the first to write there. Every program reads all of it and keeps the blocks whose tags it knows. The
host sees that everybody asks for the same thing, and learns nothing from that about who writes with whom. Bitcoin nodes get their blocks in the same way.

Lanes of their own for each pair of people would be cheaper to read. The host would then see one connection write a lane and another read
it, and that is who knows whom. We don't offer that.

| Programs that are always on | Each writes | Each reads |
|---|---|---|
| 10 | 8.8 MB a day | 88 MB a day |
| 50 | 8.8 MB a day | 442 MB a day |
| 200 | 8.8 MB a day | 1.8 GB a day |

So it is made for small hosts. A text takes one block, and arrives after ten seconds on average, and later if the phones have more to say.

The app sends every second for now, since nobody wants to wait when trying something out. That is ten times what the table says. Between two
emulators on one laptop a text then took 3 to 5 seconds to show up on the other screen. Between two programs without a screen half of 42
messages took less than a second, and the slowest took 6. With the ten seconds of real use, a move in a game takes as long as any text.

**Pictures and voice messages** go as pieces, sealed and filled up to 64 KB or 1 MB. The program that stored them then puts a public notice with their names in the
lane, and every program on the host fetches them, whether they are for it or not. Those that aren't are forgotten. This is done for up to 4 MB for each picture and
64 MB a day. A larger file, or one that came after those 64 MB, is only fetched when you tap it, and then the host sees that you fetch what the other one stored. The page
says so before you tap.

**What is taken out of pictures.** Photos are made smaller, to 2048 pixels, unless you choose the original size. The hidden data, such as the place where they
were taken, comes out either way. The same goes for a picture or a video that you send as a file. If the app doesn't know the format well enough to
do that, it asks when you choose it. A photo or video from the camera in the app isn't stored among the photos of the phone unless you save it there. A video can
have 60 MB, and the camera stops after two minutes.

What the host learns:

- how many programs run, when each of them runs, and their internet address. Tor isn't in it yet,
- that somebody stored a picture, a voice message or a file, when, its size to the next step, how many came in a row, and how many fetch it,
- that each program stores a piece of 64 KB every hour, and in the app every six minutes for now (section 8), and when somebody fetches one, which is a new phone,
- which programs are around whenever a certain other one is. On a host with few people that says a lot after a while.

A call is different. The host connects it, so it learns which two of its connections talk, when and for how long. [Calls](CALLS.md) says who learns what.

Apart from calls it doesn't learn who writes with whom, how much, or how many contacts anybody has. With *Now and then* it doesn't learn when somebody writes either.
With *Right away* it does, and it can guess at pairs over time. That is described below, under *While the app is closed*.

What a dishonest host can do is hold things back. It can lose every block or only those of one phone. The writer notices if its block isn't
there when it reads the lane. If the host shows different things to different people, a message just doesn't arrive, and it is shown
like that.

**What is missing in the host.** All of this works over the requests that there are. Three things would make it better.

- A request to add a block at the end of a common lane. Now a program asks for a number, and has to try again if somebody was faster.
- A better limit on writing. The host takes 20 blocks a second from one address and lets more of them wait. Anybody who was let in can fill the lane with rubbish.
  The host takes blocks for yesterday, today and tomorrow only, and no number that is more than 4096 beyond the last one. So it takes at least 4096 blocks to close a
  sheet, which is one part of the lane, and the programs then go on in the next. There are 64 for a day. After that the messages of that day stop.
- A way to remove old days.

**The connection** to a host that isn't on the same computer is protected. The host gives out a code with its address, its key and a pass. It follows the
pattern NKpsk0 of Noise, with secp256k1 and the hashes that Bitcoin uses. Whoever watches the network sees bytes that look random, how many there are, and
when. Without the pass the host doesn't answer at all, and nobody else can pose as the host. Everybody on a host has the same pass, so it doesn't say who
you are. An invitation carries the code of the host too, so whoever gets one can use the host.


**While the app is closed** it goes on receiving. Other messengers have Google wake the phone, and then Google learns when somebody gets a
message. Here nobody is asked. The phone sleeps, and a quiet connection to the host stays open. [Calls](CALLS.md) describes it in section 4. A call always rings
over it at once. For messages you can choose.

- *Right away* is how a new app begins. When you write, your phone rings the bell of the host, and the message reaches a sleeping phone at once. The server sees when
  you write to somebody, but not to whom or what.
- *Now and then*. Your phone rings nobody for a message, and it asks your contacts not to ring you either. The server doesn't see when you write. Messages are read about
  every ten to fifteen minutes while a phone sleeps. That goes for both directions, so yours also reach the sleeping phones of others later.
- *Now and then, and this phone stays awake* shows the server as little, and messages reach you at once. It takes much more of the battery.
- *Only while it is open* ends all of it when you close the app. What you write rings for the others as with *Right away*.

One of two people is enough for *Now and then*. If either of them has chosen it, neither rings the other for a message. The wish travels as a record like any other. A new phone
begins with *Right away* again, so choose it there once more.

**What a ring for a message shows, and what it doesn't.**

- It is one sealed block of 1 KB, like the one for a call, and goes to every phone on the host. No two have anything in common, so two rings of the same person can't be linked
  by what is in them. The host does see which connection each one comes from.
- Others on the host see that something rang. They can't tell from whom, for whom, or whether it was a message or a call. The host can tell, since a call asks for a room right
  before it rings.
- The message is in the ring, if it fits, with all that the other phone hasn't confirmed yet. The phone shows it and asks the host for nothing. It confirms the next time it looks, in the block
  that it would have sent anyway. Otherwise the host would see that one phone rings and another one moves, and would know the pair after a few messages. So you may see for
  up to a quarter of an hour that your message is at the server, although it is on the other phone already. With *Now and then* it can be half an hour, since a sleeping phone confirms one look
  later what it has found in the lane, for the same reason.
- A long text or a picture doesn't fit. The ring then says only that something came. The phone tells its owner, and gets it when it looks the next time or is picked up.
- Several messages in a row ring twice in the first half minute, once for the first and once for all the others. After that there is one ring in 30 seconds at most, and fewer if nothing is confirmed. After
  twelve without a word from the other side there are no more. If the other phone was heard within the last minute, yours waits some seconds for its confirmation, and mostly doesn't ring at all.

**What is left.** The app asks the host at once whenever the screen of the phone goes on, whatever you do with it then and whether or not anything rang. Opening the app asks nothing
that isn't asked anyway. But people pick up their phone because of a notification, and they answer. A host that notes that A rings, and that the screen of B goes on shortly after
or that B rings back, can guess after a while that the two write to each other. With *Now and then* there is no ring that it could begin with.

Android asks you to agree that the app may stay connected, and the app says so after your first contact. While the phone is awake the app takes part
in the common lane as if it were open. If the phone sleeps, the host can see the gaps, and so when your phone is asleep. A notification says who wrote
and not what, and you can make it say more or less. We haven't measured yet what this does to the battery.


## 7. Old messages

Once a day the phone takes the messages that are older than 30 days, or a year if you choose that, and seals them for the SEAL key of section 2. It has only the public half, so
it can't open them itself. Neither can somebody who takes the phone or breaks into it later. They stay on the phone and go nowhere else.
You can turn this off, and then whoever breaks into the phone can read all of it.

To read them you connect the device and approve that it gives out the key once more. The phone shows the old messages for ten minutes and
forgets the key. A hacked phone could keep it, and then has everything that was sealed so far. So the device gives a new one at the
same time, and what is sealed later is out of reach again.

The words of your seed bring back the keys, and no conversations. Those are nowhere but on the two phones. Whoever finds
the words can't read what you wrote without the phone. But they can do everything that the device can. So they can prove that they are you, and set up a new phone
in your place as in section 8.


## 8. A new phone

If the phone is lost or stolen, you take the device to a new one.

If you type words that Messages already knows on this server, a new phone doesn't begin. It would write an empty address book over the real one. The app
says that the key is in use and offers to move your contacts over.

Every hour the phone leaves an address book at the host, as a piece of 64 KB under a name made from the everyday branch, and a second piece of the same size for groups and your own picture. The app does it every six
minutes for now, since it also sends ten times as often. It has your
contacts, their public keys, the secret you share with each, and a hash of the owner keys they gave you. It has no messages. It is written whether or not anything changed, because
otherwise the host would see when you add somebody. So a contact from the last hour isn't in it, and the app shows that on their page. It does the
same on the page of a group that isn't in the second piece yet. Your picture is in that piece behind the groups, if there is room, and on the new
phone it is there as before without being sent to your contacts. It is looked
for up to 90 days back. A book that a newer version wrote isn't read by an older one, which asks you to update it first.

1. The device gives the new phone the old everyday branch, and the phone finds the book.
2. The device gives it the next generation, which the old phone doesn't have.
3. For each contact, the device signs that the everyday key is now the one of that generation (`authority_replace_many`). That covers both
   halves of the key, the one on the curve and the hash-based one. It works them out itself, so the phone can't put in another. You approve this once for up to
   256 contacts.
4. The new phone says hello to each contact. The hello has room for the signature on the curve only. Their program checks it against your owner key and opens a
   conversation with the new key on the side, where nothing goes but what follows. The old key stays in use.
5. The new phone sends the whole row, which has both signatures and takes about twenty blocks. Nothing else is sent before the row has arrived, so nothing counts as delivered while
   the key isn't taken yet. Once their program has checked both against your owner keys from the
   day you met, it takes the new key and drops the old phone. They see a line that says you have a new phone. There is nothing to click away.
6. Their program sends its owner keys again. The new phone has only the hash of them, and takes the keys if they fit it.

This hello is the pattern IK of Noise, and the first turn of the ratchet is its second half. It is sealed for the key of your contact, so the thief
can't read it or answer it. What your contacts wrote and the old phone never
confirmed is sent again to the new one. The rest stays on the old phone, unless you still have it. So the new phone doesn't say that something is
missing before the first thing it gets from a contact. What gets lost after that is said as always.

Until you do this, a thief with the unlocked phone is you to your contacts. They can also write a false address book. Your contacts'
keys in it are only believed if they were already there on the day the contact was added, and pieces at the host can't be replaced. A
contact whose keys don't agree with that day is left out, and the phone tells you. If a contact had another name on that day, the new phone shows both.
Whether you compared the words is taken from the newest book, though, and so is up to where you have the messages. So if the phone was stolen, tell
the new one how many days ago that was, and it takes a book from before. If the thief has written the next book already, your phone notices
and says on each contact's page that they aren't in it.

Somebody who has only broken the curve can say hello as your new phone, and gets no further than that. The row doesn't come, the old key stays, and after 14 days
their program forgets the attempt. What you write in the meantime goes to the old key. A real new phone is held up only until its row has arrived.

The address book keeps the signature on the curve of each contact's last change and not the whole row, because rows for all contacts wouldn't fit into 64 KB.

A contact can also have their key split over several devices. You can write with them, but this version can't check a new phone of theirs yet, so
you would have to add each other again. Their page says so.

The thief also keeps the secret that you shared when you met. We first replaced it with each new phone, and took that out again, since the
two sides could end up with different ones when a phone was replaced while the other was away. With the old secret the thief can see when
somebody says hello again, and can't read it. If you want the protection against somebody who breaks the curve one day, meet again.

If both of you replace your phones twice within about an hour, and neither has heard of the other's first new phone, you lose each other
and have to invite again.


### The other apps

You meet somebody once, in Messages. After that you can use Pay with them, or share a document in Drive, without scanning anything again. Messages carries
three records for this, and none of them makes a phone ring.

    46 introduction  wallet || invitation of that app || way to the server || row, or nothing
    47 document      number || name || 1 to read, 2 to change || sealed box
    48 rows          count || for each: wallet || row
    row              2 || generation || new everyday key || its hash-based half || height || way up || number of seeds
                       || for each seed: hash-based owner key || blind || signature on the curve || hash-based signature

A row says that somebody has changed their key in that app. The other program checks both signatures against the owner keys from the day you met, and takes the key only if both are good. A row is about 17 KB, nearly all of it the hash-based signature. That one is made once for all contacts, and the way up shows that the change for this contact is among what it signs. The name that was signed isn't in
the row, so it can't be about somebody else.

- A signed key counts if it's a later one than the last that was signed. Old signatures do nothing, whoever sends them again.
- A key that only comes with an introduction rests on the word of the other phone. A thief who has that phone can send one too. So it never takes the place of a signed key, and the first signed key puts
  it right.
- A row with first byte 1 had only the signature on the curve. It isn't taken any more.
- A row with a higher first byte is from a later version. The key that's there stays, and the app says that it needs an update.

You're asked under your own name for the person. If you say no, nothing is sent, and nobody can tell it from a phone that lies in a drawer. The question goes away after 14 days, and it can't be
asked again before that. Messages keeps one question and one row for each app, and checks at most 60 rows from a contact in an hour, so nobody can fill your phone with them.

The app of Pay and the sharing in Drive don't use this yet.


## 9. Games

There are twenty: eight ball, sea battle, chess, four in a row, cups, checkers, reversi, dots and boxes, five in a row, mancala, liar's dice, draw and
guess, three with words, archery, darts, basketball, mini golf and crokinole. A game is a
card in the conversation that goes along with its last move, and opens to the whole screen when you tap it. If the other one begins, you
stay in the conversation until it is your turn. You see the moves that were made while you
were away, one after another.

A move is a record like any other and fits into one block with a text. So the host can't tell that you play. Each side has a row of its own
moves, and both phones work out the game from the two rows. They know the rules, and a move that breaks them is left out and shown as such. If
one phone has lost something, the two give each other their rows.

A phone knows its own moves again, and those of the phone it replaced. If you replace yours twice during a game, the new one can't tell whether the moves the other
side has for you are real, and what they hid is lost. Then the game ends on both phones as one that couldn't be finished, and it doesn't count. A
game that has ended already stays as it is for whoever saw the end.

Two things this doesn't cover. If whoever started a game gets a new phone, the game is gone there and stays open on the other one, because that phone can't tell a
lost game from one that was deleted. And a changed program on a phone that is at least the third one can say of any open game that it couldn't be finished. That
gains no more than not playing on.

**Who begins** is up to the one who asks for the game. For a coin toss one phone sends the hash of a random number, the other sends a number of its
own, and then the first shows what it had. Neither can choose what comes out.

**Hidden ships.** In sea battle both phones send a hash of where the ships are, with a random number in it, before the first shot. Your
phone answers the shots by itself. At the end both show their ships, and each phone checks them against the hash and every answer. Whoever
answered wrong has lost.

**Balls.** In eight ball and cups a phone sends how you aimed and how hard you played, and not what came of it. Both work out the
rest with whole numbers, so every phone gets exactly the same shot. A changed program can't invent a result, but it can aim perfectly. In the same way
nothing stops anybody from asking a chess program.

**Dice under a cup.** In liar's dice the dice come from both phones. Before the first round each makes a row of numbers in which every one is the hash of
the next, and sends the first. When the cups are lifted each phone shows its next number, and the other one checks it. Your dice are a hash of your next
number, which only your phone knows, and of the one the other side showed last. So nobody can choose their dice, change them after a bid, or work out what
the other one has. A changed program can only refuse to lift its cup, and then the game stays open.

**Drawings.** In draw and guess the word goes along with the drawing, so that a guess is answered at once and nobody waits for the other phone.
The screen gets the word only when it was found or the five guesses are used up. A changed program could show it earlier.

**Archery.** Both shoot at the same targets in the same wind, which comes from a number of each phone, and each of you shoots when it suits. The app
sways the sight, and a phone sends where the sight was when the string was let go. Both work out the flight. An arrow is sent as a hash with a
random number in it and a copy that only your own phone can read, and what is in it follows when both have shot their three. So you can't see
how the other one did before it is your turn. A changed program can hold the sight still and correct for the wind.

**Darts.** Both begin with 301 and throw three darts a turn. Whoever gets to exactly zero first has won, and the last dart needs no double. A phone
sends how far to the side and how fast a dart was thrown, and both work out where it hits.

**Basketball.** Each of you has 45 seconds, when it suits. The hoop moves in the later part, the same way for both, and the places to throw from are the
same too. They come from a number of each phone. A phone notes every throw with its time and sends all of them at the end, first as a hash and then
open, as in the word games. The clock doesn't stop when the app is left, and there is no second round. Both work out how the ball bounces off the
rim and the board. One that goes in without touching anything counts three, and any other two.

**Mini golf.** Four holes out of ten, some of them mirrored. The numbers of both phones choose them. One of you plays a hole to its end, then the other
one plays it and the next, so you take turns at going first. A stroke is an angle, a strength, and where the moving parts were at that moment. Water
costs one stroke more, and a hole ends after seven and then counts eight.

**Crokinole.** Eight discs each, flicked from your side of a round board. If the other one has discs on the board, your shot has
to touch one of them, directly or with another disc of yours. Otherwise your disc comes off, and those of yours that it touched. A disc in the hole
counts 20, and at the end the rings count 15, 10 and 5.

In all of these a changed program can aim better than a hand, as with the pool cue.

**Words.** Anagrams, word hunt and letter blocks are played in rounds against the clock. You both get the same letters, and each of you plays
when it suits. The letters come from a number of each phone, as in a coin toss, so neither of you can choose them, and they are there once the other
phone has answered. They are drawn again until there are enough words in them that most people know.

When your time is over, your phone sends a hash of the words you found, with a random number in it, and a copy that only it can read. The
words themselves follow when both of you have played. Until then the other phone knows that you have begun or finished and nothing else. It works out
all words in the letters by itself, and what you found is one mark for each of them. So a word that isn't there can't be sent, none counts
twice, and both phones add up the points.

The clock goes on when you leave the app, and what you found up to then stays. There is no second try. But the time is kept by your own phone. A changed
program or a changed clock can give somebody more of it, a changed program can show the letters before the clock starts, and nothing stops anybody from asking a program for the words. Whoever has
sent the hash and then doesn't like how it went can keep their list to themselves, and the game stays open.

The list has 162,348 words of 3 to 12 letters and takes 375,004 bytes. It is made from SCOWL and ENABLE, and `messages/words` has
the sources, the license and the program that packs it. Your phone accepts rare and rude words, but it doesn't suggest them when it shows what nobody found.


## 10. What it doesn't stop

- A person who shows your messages to somebody else.
- A hacked phone reads and writes the conversations of the last 30 days, and everything you do on it. It can lie to you about anything,
  except on the screen of the device.
- The host can stop everything.
- Somebody who watches the whole network sees who is connected to the host.
- The messages between two people who never met rest on secp256k1. A quantum computer could open them from a recording, if it also has the
  invitation.


## 11. What Allodial Key would need

Nothing has to change for what is described here. Three changes would make it better.

1. **Words for a key.** When the device is asked for an owner key (`authority_get_pubkey`), its screen should also show eight words made
   from that key, the first 88 bits of a hash of it in the BIP39 list. Two people who meet could then read them from the
   *devices* and compare them with what the other phone shows. Without it, a phone that was hacked on the day you met can pass on a wrong key,
   and all later proofs are for that one.
2. **Opening one thing.** A request that takes a public point and gives back the shared secret with a key of the SEAL wallet, after showing which
   conversation and month it is for. Then the phone would never get the key itself, and could open one month and no more.

3. **Many at once.** `authority_replace` is approved for one contact at a time. With fifty contacts that is fifty times. A request with a list of
   contexts and one generation would need one approval, and the screen would show how many there are and let you page through them.

Messages asks the device by way of the Allodial Key app on the same phone, which has the cable. Android hands the request over and the answer back. The app lets only the requests through that
Messages needs, and the device asks before it signs or gives out a key.


## 12. Room for later

Every record has a kind, and a program that doesn't know one says so in its place.

- *Groups.* [GROUPS.md](GROUPS.md) has the design. The library has them, and the app has no screens for them yet.
- *A second computer* would need the same between your own devices.
- *Payments.* A request to pay can be signed like an answer to *Prove it*.
- *Conversations only on the device,* where the phone carries records that it can't open.


## 13. What is built

This is a first version, and nobody outside has checked it. You create a key in the app or type the words of one that you have. The app forgets the words after
that, and asks for them again when you prove a message or open old ones. You type them on keys that belong to the app, so no other keyboard sees
them. A build for testing can also start with public test words, and everybody who knows those can read what you write with them. [How to run it](../messages/README.md) is described next to the code.

| Part | State |
|---|---|
| Invitations, scanning both ways, four words | built |
| Prove it | built. You type your words for it |
| A key of your own, and a protected connection to a host anywhere | built |
| Text, replies, reactions, effects, photos, videos, a camera, files, disappearing messages | built |
| Editing and unsending, voice messages, search, forwarding, pinned and muted people | built |
| Your own name and picture | built |
| Notes to yourself | built. They are only on the phone, and nothing copies them to another one |
| Old messages under the device's key | built. In the app nobody has waited the 30 days, so it is tested only below the app |
| A new phone from the address book | built |
| Voice and video calls | built. [Calls](CALLS.md) says what was measured and what nobody has tried yet |
| Twenty games | built. Eight ball, cups, letter blocks, draw and guess, archery, darts, basketball, mini golf and crokinole can't be played with a screen reader |
| A key on a signing device | built, by way of the Allodial Key app. Tried with the device's own program on a computer and not with a real one |
| Groups | built. [Groups](GROUPS.md) says how they work and what was tested |
| Tor, payments, conversations only on the device | not built |
| Calls and messages while the app is closed | built. Only tried on an emulator, and the battery isn't measured |

**Which parts follow something known.** The Double Ratchet with sealed headers, the Noise patterns IX and IK, commitments before a short
comparison, sending at random times as in Loopix, BIP32, BIP39, BIP340 and Bech32m are other people's work. Our choice of curve and hash
in them is not what most people use, so tests by others don't cover it. These are our own and have been looked at by nobody else.

- The common lane, how a second one is chosen when somebody fills it, and the public notices for pictures.
- The random bytes and the tag in front of each block.
- The exact form of the protected connection.
- What happens after an old copy of the notes is put back.
- The address book, and the check of each contact against the day they were added.
- Sealing old messages, and a new key each time they are opened.

**How it was tested.** A simulator lets four people write, react, delete, send files, play and replace their phones, on a host that
loses, repeats and holds back blocks, while programs stop in the middle of writing their notes, go offline for days, or get an old copy of them
back. At the end everybody has to have the same conversation, without a message that was shown as arrived and didn't. Some of these worlds are run twice, once with
people who also write notes to themselves, and the host has to be asked for exactly the same both times. The last long run had 3900
such worlds. Other tests take the part of the thief, the host, somebody in the middle and a hostile contact. 200 keys and signatures were
compared with the Python in the Allodial Key repository, and they agree. The app was tried on two emulators with Android 15 that chatted, scanned
each other's codes with the emulated camera, played a game, and replaced one of the two phones. An earlier version was tried by hand on a phone. How smoothly it
moves on real hardware hasn't been measured, and it hasn't run with a real device.

**What we found by attacking it,** and changed.

- After a phone was replaced, the two sides could have different shared secrets and never find each other again. The secret now stays.
- A confirmation meant for a lost copy of the notes could make another message look as if it had arrived. It has a hash now.
- A host that hid our own blocks kept us from noticing that old notes had been put back, and nothing arrived from then on. Hours without a
  confirmation now start a new session.
- A phone whose clock had been far ahead was refused after it was replaced. The clock of the host is checked, and a new phone starts
  its count anew.
- Somebody in the middle could pass on the random number in the second code. They could also hold back their first words, learn the number for the four
  words, and answer again until those fit. Both checks take in more now, and the number is told later.
- Whoever had a copy of your keys could begin a conversation with you as any of your contacts.
- A contact could replace one of your messages by a line that says something is missing, or put a new message above older ones. The line can't
  hit another message now, and one that comes late says so.
- A phone that was replaced a second time didn't find contacts from before the first time. And if the lost phone's clock had been ahead, the first
  messages of the new one were dropped while they were shown as arrived.
- Whoever answered an old invitation again and again held up everything you sent.
- A contact could end a conversation by claiming that an invitation was used. That only counts before it has begun.
- A new phone that found an empty address book said nothing about it. Now it does, and each contact's page shows if they aren't in the book yet.
- The time for disappearing messages was forgotten when Android rebuilt the screen, so somebody could think it was on. It is kept now.
- After old notes were put back, a message could be skipped while the writer was told that it had arrived. A phone that notices a gap takes nothing more now and
  asks for everything after the last message that it is sure of.
- Whoever pasted an invitation at the first start was told that they had checked the other person face to face. Now that is only said if you scanned the code
  on their phone.

**What is still weak.**

- Anybody who was let in to a host can stop it for a day by filling the lane. That takes about 262,000 blocks, which is almost four hours from one address and less
  from several. No message is lost, they go out the day after. All guests of a host have the same pass, so the host can't tell who it was.
- On a small host, somebody who watches for weeks when programs come and go can guess who belongs together.
- The first meeting trusts the phone. If it is already hacked, it can give a wrong key for the device (section 11).
- A contact can send so many messages that your phone gets full. You can remove the contact.
- Typing your words into a phone is as safe as the phone is. A signing device keeps them away from it.
- A conversation that wasn't compared can still be used. The app says so under the name.

Some limits are 128 contacts, 60 MB for a file, and 30 days that the host is read back. Whoever is away for longer misses what was written before that,
and it is sent again when they are back, as long as the writer still has it.
