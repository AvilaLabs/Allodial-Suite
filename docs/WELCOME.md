# The first start

This is a design for the first start of every Allodial app. Most of it isn't built. Each page below says if it's there today, and
[web/welcome-try](../web/welcome-try/index.html) has all of them to click through. Open that file in a browser. It makes no key.

Most people have only known accounts. Somebody who starts here has to learn one new thing, which is that they hold the key and nobody else does. The rest
follows from that, the good and the bad.


## 1. What it has to do

1. Nobody makes a key without having seen that it can't be reset.
2. Nobody makes a second key only because they opened a second app or a second device.
3. You can tell why this is better than an account, and what it costs you.
4. A signing device, which is a small separate piece of hardware that keeps the key, is a way in on a phone and on a computer. You never type its words.
5. A key that you use in one app works in the next one on the same phone, as far as that is safe.
6. If a friend invites you to Messages, the invitation is still there when your key is made.

For each page we asked whether it would be good enough for a Bitcoin wallet.


## 2. In short

- Every app starts with the same question, whether you've used an Allodial app before. "Make a key" is the second answer and never the first.
- One page says what a key is and what it costs. The next shows 12 words to write down.
- Then the app forgets the words, and you bring them back from your paper. That is how you find out that there is no reset. If you can't do it, that key is
  gone, on the only day when that costs nothing.
- On a phone, an app that has your key can give another Allodial app its own part of it. You allow that with your fingerprint. The words aren't in it.
- The invitation comes before the key. The app keeps it while you look for a pen.
- With a signing device, Drive on a computer works today. Drive on a phone works by way of that computer. Messages needs a change in Allodial Key first.


## 3. The pages

The words here are the ones to build. "Phone" becomes "computer" where that is what you hold.

### Start

**In Drive.** Built, with other words.

> **Your files, and only yours**
> There is no account here. You have a key of your own, and one key opens every Allodial app.
> - **I've used an Allodial app before.** On this or any other device. Use the same key
> - **This is my first one.** Make your key. Have a pen and paper ready
>
> This is an early version that nobody outside the project has reviewed, so keep another copy of what you put in. You can also look around with test words
> that everybody knows.

Today the first button is "Create an Allodial Key". Somebody who opens their second app sees a word they don't know, takes the big button, and has two keys.
People know whether they've used an app before. They may not know whether they "have an Allodial Key".

**In Messages.** Built, with other words.

> **Messages that only the two of you can read**
> There is no account and no phone number. You have a key of your own, and one key opens every Allodial app.
> - **Somebody invited me.** Scan their code, or paste what they sent
> - **I've used Messages before.** Your contacts come back with your key
> - **I want to invite somebody.** You need the code of a server for that

**When another Allodial app on this phone has a key.** New. This page then comes before the others.

> **You already have a key on this phone**
> Allodial Messages uses it. Drive can use the same one, and you don't type any words.
> Use another key / **Use the same key**

### A key instead of an account

New.

> **A key instead of an account**
> With an account, a company holds the door. It can look inside, it can lock you out, and it can let in somebody who tricks it. Here only you have the key.
>
> So nobody can reset it either. You write it down as 12 words on paper. If you lose them and your devices, what the key opens is lost too.
>
> Where do you want to make it?
> - **On a signing device.** The safest way. The words never touch this phone
> - **On this phone.** With a pen and paper. Nothing else to get

The cost gets as much room as the advantage and the same size of letters. A company that encrypts everything on your side can't look inside either, so
"it can look inside" is true of most accounts and not of all. The sentence says "can" for the usual one, and we don't name anybody.

### What a signing device is

Built on a computer, with other words.

> **What a signing device is**
> It is a small piece of hardware with its own screen and buttons, used for nothing else. The words show up there and nowhere else, so a program that takes
> over your phone never sees them. You can make one from a small board that anybody can buy.
>
> *On a phone.* You prepare it once on a computer, with the Allodial Key app. After that you can add this phone from there, and you don't type the words on
> either.
>
> *On a computer.* The Allodial Key app on this computer prepares the board and leads you through writing the words down. Come back here when it's done.
>
> Back / **It's ready**

The documents of Allodial Key say not to put a real seed on any board yet. Until that is lifted, the page needs one more line, "The project doesn't
recommend it for a real key yet". "The safest way" can only be on the page before it once that line is gone. Until then it says "The words never touch this
phone".

### Write these words on paper

The words are built. The rest is new.

> **Write these words on paper**
> Put "Allodial Key" at the top, so you know what it is years from now. On the next page the app forgets them, and you bring them back from your paper.
>
> *12 words in four groups of three, inside a piece of land with four corner stones*
>
> Take no photo and make no file of them. Whoever reads these words has your key.
> Back / **They're on my paper**

It says beforehand that the next page asks for all of them. Without that, the next page would feel like a trap.

### The app has forgotten your words

New. It replaces the check with three words.

> **The app has forgotten your words**
> Avila Labs never had them, so nobody can send them to you. Type them from your paper to open Drive.
>
> *The same land, empty. With each three words a corner stone comes back. With the last one the land is whole again.*
>
> The first letters and a space are enough.
> I don't have them all / **Open Drive**

If a word is wrong it says "That isn't the key you just made. Compare each word with your paper, and choose one to change it." It doesn't say which word is
wrong, because the app can't know. It only has a hash of the key.

This page has to be true. When you leave the page with the words, the app wipes them and keeps 32 bytes, `TH("allodial-suite/v0/new-key", entropy)`. After
the last word it compares. There is no way back to the words. JavaScript can't promise that every copy in memory is overwritten, so the documents say that
the app no longer has a way to show them, and claim no more.

### I don't have them all

New.

> **Then that key is gone**
> This is what it means that nobody can reset it. Today it cost you nothing, because there was nothing behind it yet.
>
> Throw that paper away, so you never mix the two up. Then write down a new one.
> Back / **Make a new key**

"Back" goes to the empty fields and not to the words.

### Your paper works

New.

> **Your paper works**
> Keep it with the papers that you can't replace. You need it when you start on a new device and have no other way in.
>
> Nobody from Avila Labs will ever ask for these words. Whoever does wants your key.
>
> *Drive on a phone.* For now your files are only on this phone. The paper brings back the key and not the files, so keep another copy of them.
>
> *Messages.* If you lose this phone, the paper brings back your contacts for up to 90 days. Your messages are only on this phone.

In a browser, "Choose a password" comes before this page, as it does today.

### Where is your key?

Built, with other words and in another order. The ways without typing come first.

> **Where is your key?**
> - **On a signing device.** You don't type any words. *(On a computer: In the Allodial Key app, or on a signing device. The app on this computer asks if
>   Drive may open)*
> - **In Drive on another device.** Each of the two reads a code from the other
> - **On paper.** Type the 12 or 24 words
> - **I'm not sure.** What to look for

A way that doesn't work yet isn't shown. So on a phone the first one stays away until section 12 is done, and one line says "Is your key on a signing
device? Open Drive on your computer with it and choose the second way. Don't type its words here."

### Type your words

Built. Messages has letters of its own for this. Drive on a phone still uses the phone's keyboard, which is an app that sees what you type.

> **Type your words**
> These keys belong to the app, so no other app sees the words. If yours are for a signing device, connect that and leave the words on paper.

If the words open nothing, Drive today shows an empty Drive and says nothing about it. This page is new.

> **There are no files here yet**
> For now each phone and computer keeps its own, so files that you have on another one don't show up here.
>
> If you did have files on this phone, these may be the words of another key.
> Try other words / **Start here**

A key with a passphrase, or one made of several seeds, is a different key from the plain words, and nothing about the words shows it. The page for typing
takes neither. If somebody has one, their files won't open here, and only the Allodial Key app can help.

### I'm not sure

New.

> **What to look for**
> A sheet of paper with 12 or 24 words in a row, or a small device with a screen.
>
> Or an Allodial app that still opens, on any phone or computer that you've used. It can let this one in.
> - **I found something**
> - **There is nothing anywhere**

And then

> **Then nobody can bring it back**
> What that key opened stays closed. We can't open it either, and anybody who says they can is lying to you.
>
> You can make a new key. It starts with nothing in it.
> Back / **Make a new key**

### Messages, after the key

> **Your invitation is here**
> It's safe on this phone and good for 14 days from when it was made. All you need now is a key.
> - *With Drive on this phone.* **Use the key from Allodial Drive.** It's on this phone, and you don't type any words
> - *With Drive on this phone.* **Use another key**
> - *Without.* The two ways of the first page of Drive

> **You've used Messages with this key**
> Your contacts are kept for it, and they can come to this phone. One phone at a time can use Messages, so the other one stops.
>
> *With an invitation.* Your invitation is answered right after.
> *Without.* The messages themselves stay on the other phone.
> Back / **Move to this phone**

This page comes when the server already has an address book for the key. Messages looks for one before it begins. If it can't reach the server it doesn't
begin, and says "Messages can't reach the server, so it can't tell if you have contacts already. Try again when you're online."

> **Your name.** The person you write with sees it. The server doesn't.
> **Who invited you?** And a switch, "I scanned it on their phone. Leave this off if they sent it to you."

> **Call Ben and compare**
> Read these four words to each other. If Ben has the same ones, your two phones are connected and nobody is in between.
>
> *orbit maple window harbor*
>
> They're made from the connection itself. They aren't your key, so it does no harm if somebody hears them.
> They're different / **They're the same**

Somebody who just learned never to say 12 words to anybody is now told to read four words over the phone. The last line is there for them.


## 4. Which pages you see

**No key yet, in Drive.** Start, A key instead of an account, Write these words, The app has forgotten your words, Your paper works, Drive. In a browser
there is a password before the last page. That is five pages, and one of them takes a pen.

**Your key is in another app on this phone.** You already have a key on this phone, then a page of the other app that asks if you allow it, then your
fingerprint, then the app. Section 6 has the details.

**Your key is on another device.** Start, Where is your key, the two codes, and the app. This is built for Drive. Messages can't do it, because the second
code only has the key of Drive in it. A longer code could carry the part for Messages, with a question of its own on the open device.

**You have a signing device.** Section 7.

**You have words on paper.** Start, Where is your key, Type your words. Then a password in a browser, then the app or "There are no files here yet".

**You were invited to Messages.** Start, scan or paste, Your invitation is here, one of the ways above to a key, Your name, the wait for the other one, Call
Ben and compare. If the key has been used with Messages before, "You've used Messages with this key" comes before the name.

**A browser on a computer.** As in Drive. A browser can't tell if another browser or the desktop app has your key, and neither may look. So it asks. If the
Allodial Key app is open, "In the Allodial Key app" is the quickest way and no words are typed.

**The desktop app.** The same pages without the password, since the keyring of the computer keeps the seal. Docs, Sheets, Calendar and the other programs
are parts of Drive and open with it, on a computer and on a phone. There is no second sign-in for them. Their extra icons on a phone open the same app.


## 5. Showing that there is no reset

People don't take this in by reading it. In one study of 29 people, some who used cryptocurrency didn't know that the words couldn't be recovered, and the
authors advise asking for the words after they've been copied, and again later [1]. In another, "Remind me later" told people that the backup wasn't
important [2]. So we looked at three ways.

| | What you do | What's wrong with it |
|---|---|---|
| Three words and a question | You pick three of the 12, as today, and tick what happens if you lose them | In Drive you can click through it without any paper. A tick shows that somebody can find a tick |
| Start now, back up later | The app opens at once and reminds you | It is pleasant, and it is how files get lost. In Messages your contacts already depend on the key |
| **The app forgets, you bring them back** | You type all 12 from paper | It takes a minute or two longer |

We take the third. It teaches the thing itself, because for a moment you are the person who only has the paper. It also finds every mistake in the writing,
where three words would find some. The price is typing, so a word is finished by its first letters. Four are always enough in this list.

Some will copy the words into a file and paste them back. The page takes no paste, which stops a habit and not somebody who is determined. Others will stop
there because they have no pen with them. The start says to have one ready, and somebody who isn't ready can look around with the test words.

Somebody with 24 words types 24 when they sign in with paper. A key made here has 12.

**Later.** People also lose the paper. "I wrote my seed phrase on paper and now I can't remember where I hid it" is from an interview [3]. A memory doesn't
replace it. In a study with 92 people, half could still say 12 words after a week [4]. So the app asks once after a month and then once a year.

> **Do you know where your paper is?**
> It's been a month since you made your key. Go and look at the paper. You don't have to type anything.
> - **Yes, I'm looking at it.** Drive asks again in a year
> - **I can't find it**

It never asks for the words. An app that does this every month teaches people to type their words when they're asked, and that is the trick by which they
are stolen. In April 2026 a false wallet app in Apple's store asked for them, and more than 50 people lost what they had [5]. Signal does ask for its PIN
now and then, but nobody can empty anything with a Signal PIN alone.

It is a quiet line in the app and not a window in the way, and you can turn it off. If you can't find the paper, this comes.

> **You still have time**
> Drive is open here, so nothing is lost. Make a new key now, and Drive takes your files over to it.
>
> If you find the old paper later, destroy it. It still opens what somebody may have copied before.

This needs work in the engine first. Today it refuses a key if the one in use isn't in the same answer, for a good reason (STORAGE.md section 2). Until
that is built, the second answer has to say "Save a copy of your files now", and the button does that.


## 6. One key for all apps on a phone

If you sign in to Drive and install Docs, you do nothing, because Docs is in the same app. Messages is an app of its own, and there it matters.

Android keeps apps apart, so Messages can't see the key of Drive. There are four ways to deal with that.

- **Put Messages into the same app.** Then there is nothing to hand over. But Android would no longer keep the two apart. The part of Messages that reads
  what comes from the network could get at the storage of Drive and use its key in the key store. Drive has a small process with network for Mail, and it
  only carries encrypted bytes. Messages does far more. And whoever was only invited to write a message would have to install all of Drive.
- **Type the words in every app.** Simple, and it teaches people that apps ask for words. We don't want that.
- **Each app keeps the part for the other.** While you make or type your key, the app has the words in memory for a moment. It then also works out what the
  other app would need, and keeps that sealed. When the other app asks, and you allow it, it is handed over.
- **Only the Allodial Key app has a key.** All others ask it. This is the right way with a signing device. Without one, everybody would have to install a
  further app before they could write a first line.

We take the third, and the fourth as soon as the Allodial Key app is on the phone and can answer.

### What is handed over

Neither app has the words any more, and neither can work out the other's part. So the part is made at the start or not at all.

| For | What is in it | What one can do with it | What one can't |
|---|---|---|---|
| Drive | The number and the key that Drive encrypts with | Open and change your files | Read your messages, sign in anywhere, or find the next key of Drive |
| Messages | The watch-only key of wallet CHAT, its everyday branch of generation 0, and the public half of SEAL | Write and answer as you in Messages | Open files, open old messages, or replace a phone |

Both also carry the mark of the seed, eight bytes by which two apps can tell if they have the same key. The words, the entropy and the root are never in
it. What it can do is on the page where you allow it.

The part lies in the storage of the app, sealed with ChaCha20-Poly1305. The key for that takes a secret in Android's key store that only works after your
fingerprint or your screen lock. Without a screen lock no part is kept, and the second app asks for the paper. The page of Drive can put a part there and
can't read it back. It is deleted after it was handed over, or if you turn it off in the settings.

This has a cost. Drive's app now has something from which one can write as you, whether or not you ever use Messages. Somebody who takes over the phone
*and* gets your fingerprint while the app runs would have both. We think that is worth it, since such a person could also wait until you open Messages.

The part can be too old. If you got a new key for Drive since, or moved Messages to a new phone, it no longer fits. The app that gets it notices, because it
opens nothing or because the server has a newer address book. It then says so and asks for the paper. An old part is never used to begin anew.

### How they talk

1. The app that asks looks if the other one is installed, under its exact name, and if it is signed with the release key of these apps. It asks Android for
   the certificate and compares its SHA-256. If it isn't the one, there is no page about it at all.
2. It makes `t` and `T = t*G` for this one time, as the two codes do, and starts one activity of the other app by its full name, for a result. With it go a
   version and `T`.
3. The other app asks Android who called, and checks the certificate the same way. It takes no name from the request. The package that called decides which
   part it is.
4. It shows a page of its own.

   > **Let Messages use your key?**
   > It gets its own part of your key. With that it can write and answer as you in Messages. It can't open your files.
   >
   > Your words aren't on this phone, and nobody has to type them.
   > Not now / **Allow**

   For Drive it says "With that it can open and change your files in Drive. It can't read your messages."
5. You allow it, and Android asks for your fingerprint or screen lock. That opens the seal.
6. The answer goes back as in section 12 of Allodial Key's PROTOCOL.md, with another tag so the two can't be mixed up.

       shared = SHA256(ser(e * T))
       seal   = TH("allodial-suite/v0/part", shared || T || E || len(package) || package)
       answer = E || ChaCha20-Poly1305(seal, nonce 0, version || mark || part)

   `package` is the name of the one that asked, and `len` is one byte.
7. The one that asked opens it, compares `T` and the certificate once more, and goes on where it was.

Android's own permissions between apps of one maker look simpler. Its documentation advises checking the certificate instead, because an app that was
installed earlier can define the same permission first [6]. A link with a scheme of its own, such as `allodial://`, is out as well, since any app can claim
it.

### Who could abuse it

- **A false app asks for the part.** Its certificate is another one, so it gets nothing. You see "Another app asked for your key. It calls itself 'Allodial
  Notes', and it isn't from the maker of this app. It got nothing."
- **A false app pretends to have a key for you.** That would be worse, since you'd write under a key that somebody else has. The certificate is checked
  before the page appears, and again before the answer is used.
- **A false app under the name of ours was there first.** Android doesn't install a second one with that name, and its certificate is wrong.
- **A false app asks for your 12 words.** Nothing here stops that. The best we can do is that ours almost never ask, and that "Your paper works" says so.
- **Something lies over the page and catches the tap.** The page asks Android to hide windows of other apps, as the Allodial Key app does, and the
  fingerprint comes from Android itself.
- **The phone is taken over.** Then it's over. Both keys can be read when you use them.
- **The release key is stolen.** Whoever has it can also send you a false update. It has to be kept accordingly.

All of this needs one release key for all Allodial apps on Android. Today Drive and Messages are test builds with two different ones, so they'd refuse each
other. A store that builds and signs with its own keys would break it too, unless it ships the builds with our signature. How `getCallingPackage` behaves on
each version of Android we take has to be tried out when this is built. If it isn't reliable somewhere, a bound service with `Binder.getCallingUid` does the
same.

### On a computer

All programs of Drive share one sign-in. A browser and the desktop app are two devices for this purpose, and the second one signs in with the Allodial Key
app or with two codes. One app can't check there who another one is, so handing parts around in the background would be a mistake.


## 7. The signing device

| | Today | What is missing |
|---|---|---|
| **Drive on a computer, cable** | Works. The Allodial Key app asks the device, and Drive gets its own key and nothing else | Nothing |
| **Drive on a computer, codes** | The Allodial Key app can do it with boards that have a camera. Tried with an emulator only | A real board to try it on |
| **Drive on a computer, Bluetooth** | The code is there and off by default | A decision in the Allodial Key project |
| **Drive on a phone** | By way of a computer. Open Drive there with the device, then "Add a device" | K1 in section 12, for doing it directly |
| **Messages on a phone** | Not possible | K1 and K2 |

So nobody types a word for Drive. For Messages the page says that it can't use a signing device yet, and that one shouldn't type its words for that. A
separate key for Messages is the honest advice until K2 is there. It costs a second paper.

When it's built, the phone shows this.

> **Connect your signing device**
> The Allodial Key app opens and asks if Drive may use your key. Plug the device into this phone when the app asks for it. If it has a camera, the two can
> read codes from each other instead.
>
> You see the question on the device too, and you say yes there.
>
> Never type the words of a signing device into a phone.
> Back / **Open Allodial Key**

What the device gives doesn't stay on the device. Drive has its encryption key in memory while it's open, and Messages has the everyday branch. The device
keeps the words and what replaces a stolen phone. The page about it promises only that the words stay there.

### From a key on a phone to a device later

Today Drive says "A signing device keeps a key safer than a phone can, and you can move to one later", and DESIGN.md says something like it. That leads
people to type their old words into the new device. It works, and it helps little. Whoever copied the words while they were on the phone still has them. The
makers of hardware wallets say the same about words from a program [7]. It should say this.

> A signing device keeps a key safer than a phone can. You can start with one now, or change to one later with a new key.

To change, you make a **new** key on the device and take your things along.

- **Drive** encrypts everything again under the new key. It has to learn this, see section 5. It must compare the mark on the screen of the device with the
  one it got before it does anything, because an answer from somebody else would carry off every file.
- **Messages** can't do it. Your contacts know you by the owner key of the old seed, and there is no statement yet that says "this is my new one". That is
  K4. Until then you invite each other again.


## 8. Two keys already

It happens, and the apps can notice it by the mark. The mark is shown as 8 letters in the settings of each app, under "Your key". If Drive and Messages on
one phone have different ones, Drive says so once.

> **There are two keys on this phone**
> Drive and Messages each use one of their own, so you have two papers to look after.
>
> Drive can move to the key of Messages and take your files along. Then you only need that one paper. It doesn't go the other way, because your contacts
> know you by the key of Messages.
> Keep both / **Use one key**

Both apps have to be ours for that, checked as in section 6. The page only comes once Drive can move. If one of the two is empty, it is easier. Remove that
app, install it again and choose "Use the same key". Somebody who wants two keys, one for work for example, keeps both and isn't asked again.


## 9. The invitation

There are three ways to send one.

- **A plain message with the letters in it.** It works in every app, needs no server and shows nothing to anybody but the app it was sent with. The one who
  gets it has to copy and paste once.
- **A link to a web page with the letters behind a `#`.** One tap less. But that page is run by somebody, sees who opens it and when, and could be changed
  to keep the letters. Android opens the app directly only after it has checked a file on that site.
- **A link of our own kind.** Any app can claim it, and most messengers don't show it as a link.

We take the first, and maybe the second later. The message is written for somebody who has never heard of this.

> I'd like to write with you on Allodial Messages, where only the two of us can read along. Get the app from avilalabs.org, choose "Somebody invited me" and
> paste this whole message. It works once, for 14 days.
> allo1…

The app has to find the letters in the whole message. The page for adding a contact does that today, and the first page doesn't.

**The order.** The invitation is read first, checked, and stored on the phone, sealed under a key in Android's key store. Then comes the key, then the
name. Today it is only in memory. If you go for a pen and Android closes the app, it's gone, and somebody who has nothing but a half-finished app has to ask
their friend for the text again. While it waits, "Invitation kept" is at the top of each page. It is deleted when it was answered, when its 14 days are over
or when you say so. If it is too old, the page says "This invitation is over. Ask for a new one. Your key is not affected."

We thought about letting people write at once with a key for the time being and making a real one later. We're against it. The contact would be tied to a
key that nobody has written down, and moving to another one isn't possible.

**What the inviter sees.** After sending it says "Waiting for Ana. Ana may need some time, because a first key is written down on paper." When Ana has
answered, both get the four words. Whoever saw the message on its way could have answered first, and the four words show that. If you're in the same room,
one scans the other's code. Then the words aren't needed.

**The first person on a server** has nobody who invites them. They need the code of the server, from whoever runs it.

**Groups** aren't there yet. An invitation to one should lead through the same pages, with only the sentence about who invited you changed.


## 10. What is kept, and where

| | Where | Until |
|---|---|---|
| The 12 words | On paper. In memory while they are shown or typed | You leave the page |
| A hash of the new key | In memory | You typed the words, or made another |
| Drive's own key | In the storage of the app or browser, sealed by the key store, the keyring or your password | You sign out |
| The part for the other app | In the storage of the app, sealed, and only open after your fingerprint | It was handed over |
| The invitation | In the storage of Messages, sealed | It was answered, or 14 days |
| The mark of the seed | With the settings, sealed like Drive's key | You sign out |
| When to ask about the paper | With the settings | You turn it off |

Nothing of this goes to a server.


## 11. What you can lose

**Your phone.** With the paper you make the app on a new phone your own again. Drive's files on it are gone if they were nowhere else. In Messages your
contacts come back and the messages don't. If somebody else may have the phone, Messages asks how many days ago you lost it, and Drive needs a new key.

**The paper.** Nothing happens as long as an app still opens. That is the time to make a new key. If somebody may have read it, do it at once.

**The signing device.** The words are on paper, and you type them into a new device and not into a phone. The app stays open meanwhile.

**The phone and the paper.** Then it is gone. The app said so on the first day.


## 12. What Allodial Key would need

This is a request to that project. Nothing was changed there. It is in the order in which it helps us.

**K1. The phone app gives a program its encryption key.** It is what the desktop app does with `action=key` in PROTOCOL.md section 12. On a phone an address
on 127.0.0.1 doesn't fit, and here the caller can be checked. We ask for an activity that is started for a result.

    in    version (1 byte, 00), action "key", to (33 bytes), earlier (up to eight generations)
    out   E || ChaCha20-Poly1305(seal, nonce 0, be32(g) || key_g || ...)

`seal` is as in section 12, with `name` = `program:allodial-suite`. The app takes that name from a fixed list of package names and SHA-256 hashes of
certificates and never from the request. For any other caller it answers as if you had said no. It asks you on a page of its own. If the key is on a device
only, the device asks as well.

**K2. The same for Messages.** Four of the requests in DESIGN.md section 7, passed to the device and back, for the package of Messages only.

- `authority_get_watchonly` for wallet 67726584 (CHAT), and `authority_get_everyday` for it and for 83696576 (SEAL)
- `authority_replace` for contexts of these two
- `authority_sign` for contexts that begin with `chat/`

Anything else is refused, wallet 0 above all. MESSAGES.md section 11 has the reasons and two further wishes.

**K3. A mark in the answer.** The mark of each seed, as `authority_get_keyset` gives it, behind the pairs in the answers of K1 and K2, and the same mark on
the screen of the device when it asks. With it an app can tell if two apps have one key, and you can compare before Drive moves to a new one. It would
need a new version of the answer, since today's has no end mark after the pairs.

**K4. A statement that moves a contact to another seed.** The owner key of a `chat/` context signs the owner key that follows it, and the new one signs that
it accepts. `authority_swap` and `authority_move` do this for accounts at sites, and maybe one of them fits as it is.

**K5. Setting up a device from a phone.** Today it takes a computer. Without this, somebody who only has a phone can't start with a device.

**K6. Codes or Bluetooth between a phone and a device.** Only if the project wants them. A cable is enough for us.


## 13. In which order

1. **Drive, the words on its pages.** The first question, "A key instead of an account", the sentence about moving to a device, and what it says when typed
   words open nothing. Small and all in the page.
2. **Drive, the app forgets.** The page with all 12 words in place of the three.
3. **Messages, the same pages.** With them the stored invitation and pasting a whole message.
4. **The letters of the app** for typing words in Drive on a phone.
5. **One key for both apps.** After there is one release key.
6. **Drive moves to a new key.** Then the question about the paper after a month, and the page about two keys.
7. **The signing device on a phone.** As soon as K1 is there, then K2.

Before 5, a few people who have never used anything like it should go through 1 to 3 while somebody watches and says nothing. Afterwards they are asked what
they'd do if the phone fell into the water, what if the paper burned too, who could help them then, and what they'd do in the next app. Where they get it
wrong, the page is at fault.


## 14. What is still open

- Messages asks for the words again for "Prove it" and for opening old messages. That is at odds with "nobody will ever ask", since the app does. One way
  is to offer both only with a signing device. Another is to keep the key for them on the phone behind the fingerprint, which makes the proof worth less.
  We'd take the first.
- Twelve words are too much for somebody who can't see or write well. The pages work with a screen reader, but it reads the words aloud. We have no good
  answer yet.
- There is no app for the iPhone, so nothing here was checked for one.


## 15. Where this comes from

1. Mai and others, *User Mental Models of Cryptocurrency Systems*, SOUPS 2020. <https://www.usenix.org/system/files/soups2020-mai.pdf>
2. A study of MetaMask and a wallet on a separate device, 2023. <https://arxiv.org/abs/2306.06261>
3. Fröhlich and others, interviews with ten people, DIS 2020.
4. Ambati and others, SOUPS 2026. 51 percent after seven days. <https://www.usenix.org/system/files/soups2026-ambati.pdf>
5. Reports of April 2026 by BleepingComputer and AppleInsider on the false Ledger Live app.
6. Android's documentation on custom permissions. <https://developer.android.com/privacy-and-security/risks/custom-permissions>
7. Ledger Academy, on words that were made in a program.

The Bitcoin Design Guide also advises to explain the words before they are shown (<https://bitcoin.design>). It warns that writing them down at the start
can put new people off, and that is the price of section 5. Trezor lets you check your backup on the device itself, and Blockstream tells you never to
enter the words of a Jade in its app.
