# The first start

This is a design for the first start of every Allodial app. Drive and Messages have these pages. The way from one app to another
(section 6) was tried in an emulator, and not yet on a phone. "To click through" below means that a page is only in
[web/welcome-try](../web/welcome-try/index.html). Open that file in a browser. It makes no key.

Most people have only known accounts. Somebody who starts here has to learn one new thing, which is that they hold the key and nobody else does. The rest
follows from that, the good and the bad.

So the key comes first and the app second. While you get your key the pages have the name and the color of Allodial Key at the top, and no app. The app comes
back when your key opens it. Otherwise it looks like one more account for one more app. Drive and Messages have the same pages, words and motion for this.

The pages of the key are dark for everybody, also if your phone is set to light. The light goes out in 0.7 seconds when the first of them comes, and it
comes back with the app at the end. The words have a contrast of 14 to 1 there, and the smallest notes one of 6 to 1. `web/keymark.css` has the colors, and
Messages has the same ones in `res/values-mcc999`.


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
- One page says what a key is, for the whole web and not only for these apps, and another what it costs you. Then the key is made in front of you, and it gets
  a drawing that is the same in every app.
- After that you see the 12 words to write down.
- Then you type three of them from your paper, others each time. There is no way to put that off. After it the app forgets the words and says so.
- On a phone, an app that has your key can give another Allodial app its own part of it. You allow that with your fingerprint. The words aren't in it.
- The invitation and the names come before the key. The app keeps them while you look for a pen.
- With a signing device, Drive on a computer works today. Drive on a phone works by way of that computer. Messages needs a change in Allodial Key first.


## 3. The pages

The words here are the ones to build. "Phone" becomes "computer" where that is what you hold.

### Start

**In Drive.** Built.

> **Your files, and only yours**
> You don't sign up with anybody here. One key of your own opens every Allodial app.
> - **I've used an Allodial app before.** On this or any other device. Use the same key
> - **This is my first one.** Get your Allodial Key. Have a pen and paper ready
>
> This is an early version that nobody outside the project has reviewed, so keep another copy of what you put in. You can also look around with test words
> that everybody knows.

The first button used to be "Create an Allodial Key". Somebody who opens their second app sees a word they don't know, takes the big button, and has two
keys. People know whether they've used an app before. They may not know whether they "have an Allodial Key".

**In Messages.** Built.

> **Messages that only the two of you can read**
> You don't sign up with anybody here, and nobody needs your phone number. One key of your own opens every Allodial app.
> - **Somebody invited me.** Scan their code, or paste what they sent
> - **I've used Messages before.** Your contacts come back with your key
> - **I want to invite somebody.** You need the code of a server for that

**When another Allodial app is on this phone.** Built. These two ways then stand there in place of the others, in Messages after the names.

> - **Use the key from Allodial Messages.** It's on this phone, and you don't type any words
> - **Use another key**

The other app can be there without having a key, and we don't let one app find out from the other before you press this. If you do, the other app asks you
(section 6), and then this one has the key.

> *the drawing of the key, and the sign of Drive next to it*
>
> **Your Allodial Key opens this too**
> It's the same key as in Messages. Drive got its own part of it, and nobody had to type the words.
>
> They're still only on your paper. Nobody from Avila Labs will ever ask you for them. Whoever does wants your key.
> **Open Drive**

If the other app has nothing to give, the page says why that can be, and leads to the words and to a new key.

### An account you own

Built.

> *the key and the twelve apps, as plots of land. The apps get their colors one after the other. Then the view draws back once, and they are the first lit
> plots on a dark map that runs off the page*
>
> **An account you own**
> Your accounts belong to the companies behind them. They can lock one, lose it or hand it to somebody else. An Allodial Key belongs to you.
>
> It opens every Allodial app today. Any site can accept it too, without asking us. Each one gets a key of its own, so the keys don't tell them that you're
> the same person.
>
> The rest of the web doesn't yet. You're early.
> Back / **Next**

No site outside the suite accepts an Allodial Key now, and the last line says so. The page names no company and shows no sign of one, since that would look as
if they did. Two plots far away flicker once and stay dark. The keys don't connect you from one site to another, but a name or an email that you give to both
does, so the page only speaks about the keys.

The page before says that you don't sign up, and never that there is no account, because this one calls the key an account that you own.

### Nobody can reset it

Built.

> *a sheet of paper on which twelve words are written*
>
> **Nobody can reset it**
> You write it down as 12 words on paper. If you lose them and your devices, what the key opens is lost too.
>
> Where do you want to make it?
> - **On this phone.** The simple way, with a pen and paper
> - **On a signing device.** Separate hardware that's never on the internet
>
> What has to stay safe for many years needs a key that was made on a signing device. One that was made on a phone has been there, and copying its words over
> later doesn't change that.

The cost has a page and a title of its own, and nobody gets to a key without it. The simple way is the first of the two, because no signing device is
recommended yet for a key that matters. That can change places once one is. The page says "never on the internet" and not "never connected", since you
connect it by cable, and Bluetooth can be turned on in its settings.

### This is your Allodial Key

Built. You choose "On this phone", and the key is made.

> *128 points that lie anywhere. They come together as a piece of land with four corner stones and two fields*
>
> **This is your Allodial Key**
> It was made on this phone just now, and nobody else has it. This drawing comes from your key and looks the same in every Allodial app.
>
> Yours is one of about 340 trillion trillion trillion possible keys, so nobody guesses it. What can happen is that somebody sees your words, or that a
> program on this phone takes them.
> Back / **Write it down**

Twelve words carry 128 random bits, and 2^128 is about 3.4 × 10^38. That is why there are 128 points. Four become the stones and 124 the rows in the fields.
The motion takes two seconds, and the words of the page come after one and a half. A phone vibrates once, lightly, when the lines close. It plays once. If
you go back and come again, or have motion turned off, the drawing is just there.

The points blink before they settle. What they show then are other random numbers and never the bits of the key.

**What the drawing is made of.** Allodial Key has a mark for each seed, the first 8 bytes of a public key that nothing else uses. The app hashes it as
`TH("allodial-suite/v0/drawing", mark)` and takes 16 bytes of that for the corners, the border between the fields and the direction of the rows.
[web/keymark.js](../web/keymark.js) has the numbers, and an app in another language has to use the same. Messages has them in `Land.java`. We compared 3,000
drawings of the two, and every point is in the same place.

**What it gives away.** Nobody can work back from it to a word. It is like any public key in one way, which is that somebody who already has most of the
words could use it to check their guesses for the rest. It is the same in each app, so whoever sees two screens with it can tell that they belong to one
person. No server gets it.

**What it can't do.** It helps you to recognize your key, and to notice that you typed the words of another one. It proves nothing. Two keys can look alike,
above all where it is small, and somebody could search for a key that looks like yours. So no page asks you to compare it for safety. That is what the four
words in Messages are for.

An app learns the mark when the key is made there, when you type the words, or from another app. A key on a signing device or in the Allodial Key app doesn't
send it yet (K3 in section 12). Until then the plain sign of Allodial Key takes its place.

### What a signing device is

Built.

> **What a signing device is**
> It is a small piece of hardware with its own screen and buttons, used for nothing else. The words show up there and nowhere else, so a program that takes
> over your phone never sees them. You can make one from a small board that anybody can buy.
>
> *On a phone.* You prepare it once on a computer, with the Allodial Key app, and open Drive there with it. After that you can add this phone from there, and
> you don't type the words on either.
>
> *In Messages.* Messages can't use one yet. Don't type the words of a signing device into this phone. For Messages you need another key until then.
>
> *On a computer.* The Allodial Key app on this computer prepares the board and leads you through writing the words down. Come back here when it's done.
>
> It's for what has to stay safe for many years. It's also as new as this, and the project doesn't recommend it for a key that matters yet.
>
> Back / **It's ready**

The documents of Allodial Key say not to put a real seed on any board yet, and the page says so too. Once that is lifted, the last line goes, and the page
before it can say "The safest way".

### Write these words on paper

Built.

> **Write these words on paper**
> These 12 words are your key, for every app. If you lose them, nobody can give them back. Put "Allodial Key" at the top of the sheet, so you know what it is
> years from now.
>
> *12 words in four groups of three, inside the land from the page before*
>
> Take no photo and make no file of them. Whoever reads these words has your key.
> Back / **They're on my paper**

"Back" and forward again shows the same words, since they may be on paper already.

### Look at your paper

Built.

> **Look at your paper**
> Type word 2, word 7 and word 11. After that the app forgets all 12, and nobody can show them to you again.
> Back / **Continue**

Which three it is comes from the random source. Somebody who goes back to look at the words is asked for three others. If one is wrong it says "'grape' isn't
word 7. Look at your paper, or go back to the words." The first letters of a word are enough. Nothing on the page lets you do it later. On a phone it goes on
by itself after the third word, so there is no "Continue".

Until you've typed the three, the app still has all 12 in memory, and it says "after that" for that reason. It could only forget them earlier if you typed all
of them.

### Your key now opens Drive

Built. The name at the top is the app's again, and so are the light and the colors.

> *the drawing of the key, and the sign of Drive next to it, which gets its color*
>
> **Your key now opens Drive**
> Use it in the next Allodial app too, and anywhere else that accepts it.
>
> The app has forgotten the words, so they're only on your paper. Keep it with the papers that you can't replace. Nobody from Avila Labs will ever ask you
> for them. Whoever does wants your key.
>
> *Drive on a phone.* For now your files are only on this phone. The paper brings back the key and not the files, so keep another copy of them.
>
> *Messages.* If you lose this phone, the paper brings back your contacts for up to 90 days. Your messages are only on this phone. The
> app itself asks for the words only when you prove that a message is from you, or open messages that are locked.
> **Open Drive**

In a browser, "Choose a password" comes before this page. The app needs the words until the key is in use, and this page has to be true when you read it. It
comes when Drive has its own key and nothing in the app can show the words any more. JavaScript can't promise that every copy in memory was overwritten.

### Where is your key?

Built. The ways without typing come first.

> **Where is your key?**
> - **On a signing device.** You don't type any words. *(On a computer: In the Allodial Key app, or on a signing device. The app on this computer asks if
>   Drive may open)*
> - **In Drive on another device.** Each of the two reads a code from the other
> - **On paper.** Type the 12 or 24 words
> - **I'm not sure.** What to look for

A way that doesn't work yet isn't shown. So on a phone the first one stays away until section 12 is done, and one line says "Is it on a signing
device? Open Drive with it on your computer, and choose the first way here. Don't type its words into this phone."

### Type your words

Built. On a phone both apps have letters of their own for this, because the phone's keyboard is an app that sees what you type.

> **Type your words**
> These keys belong to the app, so no other app sees the words. If yours are for a signing device, leave them on paper. This app can't use one
> yet.

Then the drawing comes.

> **Your Allodial Key opens this too**
> Is this the drawing that you know from your other apps? If it's another one, you typed the words of another key.
>
> *Drive.* There are no files here yet. For now each phone and computer keeps its own.
> Try another key / **Open Drive**

Drive shows this page if the words open nothing. If there are files under them, it opens and asks nothing.

A key with a passphrase, or one made of several seeds, is a different key from the plain words, and nothing about the words shows it. The page for typing
takes neither. If somebody has one, their files won't open here, and only the Allodial Key app can help.

### I'm not sure

Built.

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

### Messages, around the key

Built, but for the key from another app.

> **Your invitation is here**
> It's safe on this phone and good for 14 days from when it was made. Who are the two of you?
>
> *Your name* and *Who invited you?* If you scanned the code, there is a switch, "I scanned it on their phone. Leave this off if they sent it to you."
> Delete this invitation
> Back / **Next**

Somebody without an invitation gives only a name there. Then the key comes.

> **All you need now is a key**
> Take your time. The invitation waits here, also if you close the app.
> - *With Drive on this phone.* **Use the key from Allodial Drive.** It's on this phone, and you don't type any words
> - *With Drive on this phone.* **Use another key**
> - *Without.* The two ways of the first page of Drive

The names come first, so that the page "Your key now opens Messages" is the last one. The words are used at once after the third one is typed, and that page
can say truthfully that they're forgotten.

> **You've used Messages with this key**
> Your contacts are kept for it, and they can come to this phone. One phone at a time can use Messages, so the other one stops.
>
> *With an invitation.* Your invitation is answered right after.
> *Without.* The messages themselves stay on the other phone.
> Back / **Move to this phone**

This page comes when the server already has an address book for the key. Messages looks for one before it begins. If it can't reach the server it doesn't
begin, and says "Messages can't reach the server, so it can't tell if you have contacts already. Try again when you're online."

> **Call Ben and compare**
> Read these four words to each other. If Ben has the same ones, your two phones are connected and nobody is in between.
>
> *orbit maple window harbor*
>
> They're made from the connection itself. They aren't your key, so it does no harm if somebody hears them.
> They're different / **They're the same**

Somebody who just learned never to say 12 words to anybody is now told to read four words over the phone. The last line is there for them.


## 4. Which pages you see

**No key yet, in Drive.** Start, An account you own, Nobody can reset it, This is your Allodial Key, Write these words, Look at your paper, Your key now
opens Drive. In a browser there is a password before the last page. On a phone that is six taps and three words.

**Your key is in another app on this phone.** Your Allodial Key opens this too, then a page of the other app that asks if you allow it, then your
fingerprint, then the app. Section 6 has the details.

**Your key is on another device.** Start, Where is your key, the two codes, and the app. This is built for Drive. Messages can't do it, because the second
code only has the key of Drive in it. A longer code could carry the part for Messages, with a question of its own on the open device.

**You have a signing device.** Section 7.

**You have words on paper.** Start, Where is your key, Type your words. Then a password in a browser, then Your Allodial Key opens this too.

**You were invited to Messages.** Start, scan or paste, Your invitation is here, one of the ways above to a key, the wait for the other one, Call Ben
and compare. If the key has been used with Messages before, "You've used Messages with this key" comes after it.

**A browser on a computer.** As in Drive. A browser can't tell if another browser or the desktop app has your key, and neither may look. So it asks. If the
Allodial Key app is open, "In the Allodial Key app" is the quickest way and no words are typed.

**The desktop app.** The same pages without the password, since the keyring of the computer keeps the seal. Docs, Sheets, Calendar and the other programs
are parts of Drive and open with it, on a computer and on a phone. There is no second sign-in for them. Their extra icons on a phone open the same app.


## 5. Showing that there is no reset

People don't take this in by reading it. In one study of 29 people, some who used cryptocurrency didn't know that the words couldn't be recovered, and the
authors advise asking for the words after they've been copied, and again later [1]. In another, "Remind me later" told people that the backup wasn't
important [2]. So we looked at four ways.

| | What you do | What's wrong with it |
|---|---|---|
| Pick from a list | You pick three of the 12 from six buttons each. Drive did this | You can click through it without any paper |
| All 12 | The app forgets them at once, and you bring back every word | It finds every mistake. It is also a lot of typing at a moment when you want to begin |
| Start now, back up later | The app opens at once and reminds you | It is pleasant, and it is how files get lost. In Messages your contacts already depend on the key |
| **Three words, typed** | You type three from your paper, others each time you go back | A mistake in one of the other nine isn't found |

We take the last one. It shows that there is a paper and that you can read it, and it is what people know from Bitcoin wallets. That there is no reset is
said twice before it, in plain words on the page where you decide and again above the words. Then the page that comes after says that the app has none of
them left.

The mistake in one of the other nine is real. A word that isn't in the list, or two that changed places, would come out only when you need the paper. Drive
could offer to check a whole paper in its settings, for whoever wants that. It isn't built.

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

The steps under the owner key of CHAT aren't hardened. Whoever has the watch-only key with its chain code and the private owner key of any one context can
work out the private key of that whole branch. So no private owner key may ever be in a part, in an app that has the watch-only key, or in the same record.
A test makes sure that a part has exactly the fields above and that nothing in it leads further up or into another branch.

The part lies in the storage of the app, sealed with ChaCha20-Poly1305. The key for that takes a secret in Android's key store that only works after your
fingerprint or your screen lock. The app makes this secret, uses it once and puts it there, so you aren't asked for anything while you make your key.
Without a screen lock no part is kept, and the second app asks for the paper. The page of Drive can put a part there and can't read it back. It is deleted
after it was handed over, or if you turn it off in the settings.

**Another way for whoever wants one.** This is what happens if you do nothing. Built. On the page "Nobody can reset it" and on
"Type your words" there is one quiet line on a phone, "Advanced". It opens this.

> **Messages and this key**
> - **Keep a part for Messages.** If you install it, it opens with this key and asks for no words. *This is how it is if you choose nothing*
> - **Keep nothing.** Messages asks for your paper. Drive has nothing on this phone with which one could write as you
> - **Another key for Messages.** Nobody can tell that the two belong to one person, not even with both keys. You have a second paper to look after

The same page is in the settings of Drive, and of Messages for the other direction. Turning it off deletes the part at once. Turning it on again takes the
words, since the app doesn't have them any more, and the page says so. "Another key" keeps no part and has Messages start with making a key.

This has a cost. Drive's app now has something from which one can write as you, whether or not you ever use Messages. Somebody who takes over the phone
*and* gets your fingerprint while the app runs would have both. We think that is worth it, since such a person could also wait until you open Messages.

The part can be too old. If you got a new key for Drive since, or moved Messages to a new phone, it no longer fits. The app that gets it notices, because it
opens nothing or because the server has a newer address book. It then says so and asks for the paper. An old part is never used to begin anew.

### How they talk

1. The app that asks looks if the other one is installed, under its exact name, and if it is
   signed with the same key as itself. It asks Android for both certificates and compares their SHA-256. If they differ, there is no page about it at all.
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
- **A false app asks for your 12 words.** Nothing here stops that. The best we can do is that ours almost never ask, and that "Your key now opens Drive" says so.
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

Drive used to say "A signing device keeps a key safer than a phone can, and you can move to one later". That leads people to type their old words into the
new device. It works, and it helps little. Whoever copied the words while they were on the phone still has them. The makers of hardware wallets say the same
about words from a program [7]. So Drive doesn't say it any more, and offers a device before a key is made.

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

> I'd like to write with you on Allodial Messages, where only the two of us can read along. In the app, choose "Somebody invited me" and paste
> this whole message. It works once, for 14 days.
> allo1…

The app finds the letters in the whole message, also if they were broken into lines or something stands after them. Once people can get the app somewhere, the
message has to say where.

If only a part of it was copied, or a letter is wrong, what was pasted stays in the field, and the reason stands below it until the text changes. The app
can't tell a missing letter from a wrong one, so it names both. The camera stays on when it reads a code of something else, and says so.

**The order.** The invitation is read first, checked, and stored on the phone, sealed under a key in Android's key store. Then come the names, then the key.
So you can go for a pen, and Android can close the app in the meantime. While it waits, "Invitation kept" is at the top of each page. It is deleted when it
was answered, 14 days after it came, or when you say so. If it turns out to be used or too old, the last page says so, and that your key is not affected.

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
| The 12 words | On paper. In memory while they are shown or typed | The key is in use, or you leave |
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

1. **Drive, its pages.** Built.
2. **The letters of the app** for typing words in Drive on a phone. Built.
3. **Messages, the same pages** and the same drawing. With them the stored invitation and pasting a whole message. Built.
4. **One key for both apps**, with the page "Advanced". Built, and tried in an emulator with `handover/try.mjs`. It works only between two apps
   that are signed with the same key.
5. **Drive moves to a new key.** Then the question about the paper after a month, and the page about two keys.
6. **The signing device on a phone.** As soon as K1 is there, then K2.

Before 4, a few people who have never used anything like it should go through 1 to 3 while somebody watches and says nothing. Afterwards they are asked what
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
can put new people off, and that is the price of section 5. Trezor lets you check your backup on the device itself, and Blockstream tells you never to enter
the words of a Jade in its app.