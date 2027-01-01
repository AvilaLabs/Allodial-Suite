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
4. A signing device, which is a small separate piece of hardware that keeps the key, is a way in on a phone and on a computer. You never type its key.
5. A key that you use in one app works in the next one on the same phone, as far as that is safe.
6. If a friend invites you to Messages, the invitation is still there when your key is made.

For each page we asked whether it would be good enough for a Bitcoin wallet.


## 2. In short

- Every app starts with the same question, whether you've used an Allodial app before. "Make a key" is the second answer and never the first.
- One page shows what an account is today and what takes its place, one that any website can accept a key, and one what it costs you.
- Then the key is made in front of you. It is 12 words, and you write them down.
- Then you type three of them from your paper, others each time. There is no way to put that off. After it the app forgets the key and says so.
- The last page says what follows from your key in the app that you're in. It has the drawing of your key, which is the same in every app.
- On a phone, an app that has your key can give another Allodial app its own part of it. You allow that with your fingerprint. The words aren't in it.
- The invitation and the names come before the key. The app keeps them while you look for a pen.
- With a signing device, Drive on a computer works today. Drive on a phone works by way of that computer. Messages needs a change in Allodial Key first.


## 3. The pages

Everywhere the words are called the key. They don't open it or bring it back, they are it. So a page says "Type your key" and "Your key is only on your
paper", and "words" is only used where it is about single ones.

What the pages between "I'm new" and "Open Drive" say, and in which order they come, is in [web/first.js](../web/first.js). Drive, Messages and
the pages to click through all read that file, so a change there is a change in all of them. What is drawn on them is in
[web/keyart.js](../web/keyart.js), and in `KeyArt.java` for Messages.

### Start

**In Drive.** Built.

> **Private file storage**
> No email or password needed. You sign in to every Allodial app with one key that only you have.
> - **I've used an Allodial app before.** Sign in with the same key
> - **I'm new.** Create your key
>
> This is an early version that hasn't had an outside review, so keep another copy of your files. You can also try a demo.

The first button used to be "Create an Allodial Key". Somebody who opens their second app sees a word they don't know, takes the big button, and has two
keys. People know whether they've used an app before. They may not know whether they "have an Allodial Key".

**In Messages.** Built.

> **Private messages**
> No email and no phone number. You sign in to every Allodial app with one key that only you have.
> - **I've used an Allodial app before.** Sign in with the same key
> - **I'm new.** Create your key
> - **I have an invitation.** Scan or paste it
>
> Advanced

The app comes with the code of our server (`SERVER` in `messages/phone/build.sh`) and uses it by itself. **Advanced** is for somebody who runs a server of
their own, and nobody else is ever asked about one. After "I'm new" the name comes once the key is there, and nothing leads back to the words from that page.
After "I've used an Allodial app before" the app looks for an address book of this key first. If there is one, it offers to restore the contacts, and
otherwise it asks for the name. Whoever begins with an invitation gets the key after the names.

The list of conversations is empty then, and its button is **Invite a friend**.

A build without a code asks for a server after the key, on a page called *Connect with people*. That is only for trying things out.

**When another Allodial app is on this phone.** Built. These two ways then stand there in place of the others. In Messages they come after "I've used an Allodial app before", or after the names of an invitation.

> - **Use your key from Allodial Messages.** You don't have to enter it again
> - **Use another key**

The other app can be there without having a key, and we don't let one app find out from the other before you press this. If you do, the other app asks you
(section 6), and then this one has the key.

> *the drawing of the key, and the sign of Drive next to it*
>
> **Your Allodial Key opens this too**
> You're using the same key as in Messages.
>
> Your key exists only on your paper. We'll never ask you for it.
> **Open Drive**

If the other app has nothing to give, the page says why that can be, and leads to typing the key and to a new one.

### An account you own

Built.

> *a login with an email and a password. It falls apart into points, and they become one button, "Continue with your Allodial Key"*
>
> **An account you own**
> When you sign in with an email, a company controls the account. It can reset, lock or close it.
>
> An Allodial Key belongs to you. No company issues it, and none can take it away.
> Back / **Next**

Everybody has seen a login, so the page starts there. The page before says that you don't sign up, and never that there is no account, because this one calls
the key an account that you own.

### One key for any website

Built.

> *plots of land with a site on each, among them a shop, a bank and a school, and the Allodial apps in the middle. The login of each site turns into a key, one
> after the other*
>
> **One key for any website**
> Any website can accept it in place of an email and a password, and doesn't have to ask us. Each one gets a different key from you, so the keys don't tell
> them that you're the same person.
>
> Today it works with the Allodial apps. Other websites have to add support for it, and none has yet.
> Back / **Next**

Messages has one page in place of these two, with the drawing of the second:

> **An account you own**
> Messages uses an Allodial Key instead of your phone number. No company issues it, and none can take it away.
>
> The same key signs you in to every Allodial app. Any website can accept it too, but none outside of our apps does yet.
> **Next**

No site outside the suite accepts an Allodial Key now, and the page says so. The sites are only kinds of sites. The page names no company and shows no sign
of one, since that would look as if they did. The keys don't connect you from one site to another, but a name or an email that you give to both does, so the
page only speaks about the keys.

### Your key is 12 words

Built.

> *a sheet of paper on which twelve words are written*
>
> **Your key is 12 words**
> You write them on paper. No one can reset them.
>
> If you lose the paper and your devices, you lose everything the key opens. We can't recover it for you.
>
> Where do you want to create it?
> - **On this phone.** Quick start. You'll need a pen and paper
> - **On a signing device.** A separate device that's never online
>
> For long-term security, use a signing device.

Messages doesn't work with a signing device yet, so there the only way is **Create my key**, without the question. It tells about signing devices after the key is there.

The cost has the first line of the page, in bright letters, and nobody gets to a key without it. All of this page has to be on the screen at normal letter
size, on a small phone too. The simple way is the first of the two, because no signing device is recommended yet for a key that matters. That can change
places once one is. The page says "never on the internet" and not "never connected", since you connect it by cable, and Bluetooth can be turned on in its
settings.

### These 12 words are your key

Built. You choose "On this phone", and the key is made.

> *128 points that lie anywhere. They go to where the words are, and then they are the words. A piece of land with four corner stones closes around them*
>
> **These 12 words are your key**
> The words don't unlock your key. They are your key. Anyone who has them has your key, so never share them.
>
> Write them on paper and put "Allodial Key" at the top. Take no photo and make no file of them.
>
> They were picked at random on this phone just now. There are about 340 trillion trillion trillion such keys, so nobody guesses yours.
> Back / **I wrote it down**

Once you know that the words are the key, a thief only has to ask for them. So the page says that nobody ever needs them, and the pages on which you type your
key and the settings of both apps say it too.

> You only type it when you open an Allodial app yourself. No website, no shop and nobody who writes or calls ever needs it. Whoever asks you for it wants to
> take it.

A website that accepts your key gets a key of its own from you and never the words.

Most people take the words for a very long password, or for something that brings a password back. So the points turn into the words in front of you, and
nothing else is there that the words could open.

Twelve words carry 128 random bits, and 2^128 is about 3.4 × 10^38. That is why there are 128 points. Each word stands for 11 of them. The last word has 7,
and its other 4 are worked out from the rest. The motion takes two and a half seconds and plays once. A phone vibrates once, lightly, when the points are the
words. "Back" and forward again shows the same words, since they may be on paper already, and they are just there then, as they are with motion turned off.

The points blink before they move. What they show then are other random numbers and never the bits of the key. The land has the corners that it has in the
drawing of the key.

No picture of the screen can be taken here on a phone, nor of the pages on which you type words. The same goes for the field where you paste an invitation or
the code of a server during the first start. Every other page can be captured, also the one with the drawing.

### The drawing of a key

Built. It comes on the last page, and wherever an app says which key it is under.

**What it is made of.** Allodial Key has a mark for each key, the first 8 bytes of a public key that nothing else uses. The app hashes it as
`TH("allodial-suite/v0/drawing", mark)` and takes 16 bytes of that for the corners, the border between the fields and the direction of the rows.
[web/keymark.js](../web/keymark.js) has the numbers, and an app in another language has to use the same. Messages has them in `Land.java`.

**What it gives away.** Nobody can work back from it to a word. It is like any public key in one way, which is that somebody who already has most of the
words could use it to check their guesses for the rest. It is the same in each app, so whoever sees two screens with it can tell that they belong to one
person. No server gets it.

**What it can't do.** It helps you to recognize your key, and to notice that you typed another one. It proves nothing. Two keys can look alike, above all
where it is small, and somebody could search for a key that looks like yours. So no page asks you to compare it for safety. That is what the four words in
Messages are for.

An app learns the mark when the key is made there, when you type it, or from another app. A key on a signing device or in the Allodial Key app doesn't send
it yet (K3 in section 12). Until then the plain sign of Allodial Key takes its place.

### What's a signing device?

Built.

> **What's a signing device?**
> It is a small piece of hardware with its own screen and buttons, used for nothing else. Your key shows up there and nowhere else, so a program that takes
> over your phone never sees it. You can make one from a small board that anybody can buy.
>
> *On a phone.* You prepare it once on a computer, with the Allodial Key app, and open Drive there with it. After that you can add this phone from there, and
> you don't type your key on either.
>
> *In Messages.* Messages doesn't support signing devices yet. When you get one, create a new key on it. The words from this phone don't belong on
> the device, and the device's words don't belong on this phone.
>
> *On a computer.* Set up your signing device in the Allodial Key app on this computer, then come back here.
>
> It's meant for long-term security, but it's also new, and we don't recommend it for important keys yet.
>
> Back / **It's ready**

The documents of Allodial Key say not to put a real seed on any board yet, and the page says so too. Once that is lifted, the last line goes, and the page
before it can say "The safest way".

### Check your key

Built.

> **Check your key**
> Look at your paper and type word 2, word 7 and word 11. After that the app forgets your key, and nobody can show it to you again.
> Back / **Continue**

Which three it is comes from the random source. Somebody who goes back to look at the words is asked for three others. If one is wrong it says "'grape' isn't
word 7. Check your paper, or go back to see the words." The first letters of a word are enough. Nothing on the page lets you do it later. On a phone it goes on
by itself after the third word, so there is no "Continue".

Until you've typed the three, the app still has all 12 in memory, and it says "after that" for that reason. It could only forget them earlier if you typed all
of them.

### Your key is ready

Built. Only somebody who has just made a key here sees it, once the key is in use.

> **Your key is ready**
> You wrote it down and checked it, so you can start. A key created on a phone is called a hot seed, because the phone goes online.
>
> For long-term security, you'll want a key from a signing device, a small device that stays offline.
>
> You'll be able to move everything to a new key on a signing device. We're still building that.
>
> What's a signing device?
> **Continue**

It comes after the key and not before it, because before it nobody knows yet what is meant. The title used to be "This is a hot seed", and people who were new
took it for a warning that something had gone wrong. The mistake that suggests itself is to type the old words into the new device. The page about signing
devices names it, since that is where somebody goes who thinks about getting one. The sentence about moving changes with `movable` in
[web/first.js](../web/first.js), which is off until Drive and Messages can both do it. With it on, the same place says that you can move at any time, and
the settings have a button for it.

It isn't repeated. In the settings of both apps, "Your key" says what is known about it.

| It says | When |
|---|---|
| Hot seed, made on this phone | you made it in this app |
| Hot seed, typed on this phone | you typed the words here |
| Hot seed, the same one as in Drive | the other app handed over its part |
| Hot seed, used on this phone | this app has words but no note on where they came from, as after an update |
| From another device | it came by code, and this phone doesn't know where it was made |
| From the Allodial Key app | the app holds it, and Drive isn't told yet if it is on a signing device |
| On a signing device | the answer says so. That needs K3 in section 12, so nothing shows it yet |

An app that doesn't know says so, and never says "on a signing device" as a guess. The note is a word in the app's own settings and has nothing of the key.

### Your key now opens Drive

Built. The name at the top is the app's again, and so are the light and the colors.

> *the drawing of the key, and the sign of Drive next to it, which gets its color.* This picture is made from your key. You'll see it in every Allodial app.
>
> **Your key now opens Drive**
> - **No email and no reset.** So no one can get your files by resetting your password.
> - **Your files are locked with your key.** The server that stores them can't open them.
> - **No one can take your key away.** If a server drops you, you still have your key and your copies.
>
> Your key exists only on your paper. Keep it safe. We'll never ask you for it.
>
> *Drive on a phone.* Your files are only on this phone for now. Your key can't restore them, so keep another copy.
>
> Try your key in a sample shop
> **Open Drive**

In Messages the three lines are

> - **No phone number and no email.** So no one can get in by taking over your number.
> - **Only the two of you can read it.** The server can't.
> - **No directory.** People can't look you up. They can only message you once you've connected.

They say what follows from the key, and not that no other app can do it, because others work without a number too. What happens if you lose the phone stands
where you've compared the four words with somebody, since that is when there is something to lose.

The shop is only a link, and nobody has to go there. It has one button, "Continue with your Allodial Key", and then says that you're signed in and as whom.
It says that it's made up. Nothing of your key is used for it.

In a browser, "Choose a password" comes before the last two pages. The app needs the words until the key is in use, and this page has to be true when you read it. It
comes when Drive has its own key and nothing in the app can show the words any more. JavaScript can't promise that every copy in memory was overwritten.

### Where is your key?

Built. The ways without typing come first.

> **Where is your key?**
> - **On a signing device.** You don't type your key. *(On a computer: In the Allodial Key app or on a signing device. The app on this computer asks if
>   Drive may open)*
> - **In Drive on another device.** Scan a code on each device
> - **On paper.** Enter your key (12 or 24 words)
> - **I'm not sure.** What to look for

A way that doesn't work yet isn't shown. So on a phone the first one stays away until section 12 is done, and one line says "Is it on a signing
device? Open Drive with it on your computer, and choose the first way here. Don't type its key into this phone."

### Type your key

Built. On a phone both apps have letters of their own for this, because the phone's keyboard is an app that sees what you type.

> **Type your key**
> This keyboard is built into the app, so no other app can see your key. Don't enter the key of a signing device.

Then the drawing comes.

> **Your Allodial Key opens this too**
> Is this the same picture you see in your other apps? If not, you entered a different key.
>
> *Drive.* No files yet. For now, each device keeps its own files.
> Try another key / **Open Drive**

Drive shows this page if the words open nothing. If there are files under them, it opens and asks nothing.

A key with a passphrase, or one made of several seeds, is a different key from the plain words, and nothing about the words shows it. The page for typing
takes neither. If somebody has one, their files won't open here, and only the Allodial Key app can help.

### I'm not sure

Built.

> **What to look for**
> Look for a sheet of paper with 12 or 24 words, or a small device with a screen.
>
> Or use any phone or computer where an Allodial app still opens. You can add this one from there.
> - **I found something**
> - **I can't find it**

And then

> **A lost key can't be recovered**
> You can't get back into anything that key opened, and neither can we. Anyone who says they can is trying to scam you.
>
> You can create a new key and start fresh.
> Back / **Create a new key**

### Messages, around the key

Built, but for the key from another app.

> **Invitation added**
> It expires 14 days after it was created.
>
> *Your name* and *Who invited you?* If you scanned the code, there is a switch, "I scanned it from their phone. Leave this off if they sent it to you"
> Delete this invitation
> Back / **Next**

Somebody without an invitation gives only a name there. Then the key comes.

> **Now you need a key**
> Your invitation is saved, even if you close the app.
> - *With Drive on this phone.* **Use your key from Allodial Drive.** You don't have to enter it again
> - *With Drive on this phone.* **Use another key**
> - *Without.* The two ways of the first page of Drive

The names come first, so that the page "Your key now opens Messages" is the last one. The words are used at once after the third one is typed, and that page
can say truthfully that they're forgotten.

> **You've used Messages with this key**
> You can restore your contacts on this phone. Messages works on one phone at a time, so your other phone will be signed out.
>
> *With an invitation.* Your invitation will be answered next.
> *Without.* Your messages stay on the other phone.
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

**No key yet, in Drive.** Start, An account you own, One key for any website, Your key is 12 words, These 12 words are your key, Type
three words of your key, Your key is ready, Your key now opens Drive. In a browser there is a password after the three words. On a phone that is seven taps
and three words.

**Your key is in another app on this phone.** Your Allodial Key opens this too, then a page of the other app that asks if you allow it, then your
fingerprint, then the app. Section 6 has the details.

**Your key is on another device.** Start, Where is your key, the two codes, and the app. This is built for Drive. Messages can't do it, because the second
code only has the key of Drive in it. A longer code could carry the part for Messages, with a question of its own on the open device.

**You have a signing device.** Section 7.

**You have words on paper.** Start, Where is your key, Type your key. Then a password in a browser, then Your Allodial Key opens this too.

**You were invited to Messages.** Start, scan or paste, Invitation added, one of the ways above to a key, the wait for the other one, Call Ben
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

We take the last one. It shows that there is a paper and that you can read it, and it is what people know from Bitcoin wallets. That there is no reset
is the first line of the page on which you decide. The page with the words says that they are the key, and the last one that the key is only on
your paper.

The mistake in one of the other nine is real. A word that isn't in the list, or two that changed places, would come out only when you need the paper. Drive
could offer to check a whole paper in its settings, for whoever wants that. It isn't built.

Somebody with 24 words types 24 when they sign in with paper. A key made here has 12.

**Later.** People also lose the paper. "I wrote my seed phrase on paper and now I can't remember where I hid it" is from an interview [3]. A memory doesn't
replace it. In a study with 92 people, half could still say 12 words after a week [4]. So the app asks once after a month and then once a year.

> **Do you know where your paper is?**
> It's been a month since you made your key. Go and look at the paper. You don't have to type anything.
> It's a hot seed. For what has to stay safe for many years, make a new key on a signing device.
> - **Yes, I'm looking at it.** Drive asks again in a year
> - **I can't find it**

It never asks for the words. An app that does this every month teaches people to type their words when they're asked, and that is the trick by which they
are stolen. In April 2026 a false wallet app in Apple's store asked for them, and more than 50 people lost what they had [5]. Signal does ask for its PIN
now and then, but nobody can empty anything with a Signal PIN alone.

The line about the hot seed is there after the first month and not again. It is a quiet line in the app and not a window in the way, and you can turn it off. If you can't find the paper, this comes.

> **You still have time**
> Drive is open here, so nothing is lost. Create a new key now, and Drive takes your files over to it.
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

Every part begins with the same things.

| | |
|---|---|
| Its version | 3. Another one is refused with a sentence |
| The mark of the seed | eight bytes by which two apps can tell if they have the same key |
| The app it is for | Messages, Pay or Drive. No other one reads it |
| For each of the three wallets CHAT, PAY and FILE | the watch-only key with its chain code, and the public half of the hash-based owner key |

With the last row an app can give somebody your owner keys for all three apps on the day you meet, in whatever app that is. A wallet that a version doesn't
know belongs to a later app and is passed over. Then comes what only this app gets.

| For | What is in it | What one can do with it | What one can't |
|---|---|---|---|
| Messages | The everyday branch of CHAT, and the public half of SEAL | Write and answer as you in Messages | Open files, open old messages, spend, or replace a phone |
| Pay | The everyday branch of PAY, and the first account for test coins | Talk to people as you in Pay, and spend what is on that account | Open files, read messages, or reach savings and later accounts |
| Drive | The everyday branch of FILE, and the number and the key that Drive encrypts with | Open and change your files, and share as you | Read your messages, sign in anywhere, or find the next key of Drive |

All of these are of generation 0. The words, the entropy and the root are never in a part. What it can do is on the page where you allow it, for all apps in
`handover/…/Allow.java`. No part may allow more than that page says, so the page changes first. The bytes are in `core/src/part.rs`.

Drive keeps its everyday branch and the watch-only keys in its notes and doesn't use them yet, and there is no app for Pay. They are in the parts now because
nobody could add them later without the words.

The steps under an owner key aren't hardened. Whoever has the watch-only key with its chain code and the private owner key of any one context can work out
the private key of that whole branch. So no private owner key may ever be in a part, in an app that has the watch-only key, or in the same record. Every
app has three watch-only keys now, so this counts for all three wallets. A test makes sure that a part has exactly the fields above, and that nothing in it
leads further up, into another branch, or to the savings.

The part lies in the storage of the app, sealed with ChaCha20-Poly1305. The key for that takes a secret in Android's key store that only works after your
fingerprint or your screen lock. The app makes this secret, uses it once and puts it there, so you aren't asked for anything while you make your key.
Without a screen lock no part is kept, and the second app asks for the paper. The page of Drive can put a part there and can't read it back. Each part has a
file and a secret of its own, named after the app it's for. It is deleted after it was handed over, if you turn it off in the settings, if that app has
its key from somewhere else by then, or if the app that keeps it forgets its key.

Drive keeps a part for Messages and one for Pay. Messages keeps one for Drive and one for Pay. A new app asks Drive first and then Messages, and then you type
the words. An app that was opened with a part has never seen the words. So it can't make parts for others, and it says so.

**Another way for whoever wants one.** This is what happens if you do nothing. Built. On the page "Your key is 12 words" and on
"Type your key" there is one quiet line on a phone, "Advanced". It opens a list of our other apps, and each of them leads to a page like this.

> **Messages and this key**
> - **Share this key with Messages.** If you install it, it opens with this key, and you don't type it. *This is how it is if you choose nothing*
> - **Keep nothing.** Messages asks for your paper. Drive has nothing on this phone with which one could write as you
> - **Another key for Messages.** Nobody can tell that the two belong to one person, not even with both keys. You have a second paper to look after

The same pages are in the settings of Drive and of Messages. Turning one off deletes the part at once. Turning it on again takes the
words, since the app doesn't have them any more, and the page says so. "Another key" keeps no part and has Messages start with making a key.

This has a cost. Drive's app now has something from which one can write as you, whether or not you ever use Messages. Somebody who takes over the phone
*and* gets your fingerprint while the app runs would have both. We think that is worth it, since such a person could also wait until you open Messages.
It is the same with the part for Pay, with which one can spend what is on its first account. Nothing is on that account before you use Pay, and a Pay that
was opened with the words never uses it.

The part can be too old. If you got a new key for Drive since, or moved Messages to a new phone, it no longer fits. The app that gets it notices, because it
opens nothing or because the server has a newer address book. It then says so and asks for the paper. An old part is never used to begin anew.

### How they talk

1. The app that asks looks if the other one is installed, under its exact name, and if it is
   signed with the same key as itself. It asks Android for both certificates and compares their SHA-256. If they differ, there is no page about it at all.
2. It makes `t` and `T = t*G` for this one time, as the two codes do, and starts one activity of the other app by its full name, for a result. With it go a
   version, which is 2, and `T`.
3. The other app asks Android who called, and checks the certificate the same way. It takes no name from the request. The package that called decides which
   part it is. It answers a version that it doesn't know with "needs an update", and the page of the app that asked says to update both.
4. It shows a page of its own.

   > **Let Messages use your key?**
   > It gets its own part of your key. With that it can send messages as you in Messages. It can't open your files.
   >
   > It can also show people that you are the same person in our other apps.
   >
   > The 12 words aren't on this phone, and nobody has to type them.
   > Not now / **Allow**

   For Drive it says "With that it can open and change your files in Drive, and share as you. It can't read your messages." For Pay it says "With that it can
   spend your money in Pay, and talk to people as you there. It can't open your files or read your messages."
5. You allow it, and Android asks for your fingerprint or screen lock. That opens the seal.
6. The answer goes back as in section 12 of Allodial Key's PROTOCOL.md, with another tag so the two can't be mixed up.

       shared = SHA256(ser(e * T))
       seal   = TH("allodial-suite/v0/part", shared || T || E || len(package) || package)
       answer = E || ChaCha20-Poly1305(seal, nonce 0, part)

   `package` is the name of the one that asked, and `len` is one byte.
7. The one that asked opens it, compares `T` and the certificate once more, and goes on where it was.

Two more things go the same way, by starting the same activity, and the same check of the caller comes first.

| What is asked | What goes with it | What comes back |
|---|---|---|
| Whether both show the same people | the mark of the key | yes or no |
| That the part for the one who asks is deleted | nothing | whether the other app has a key too. The parts for other apps stay |

**The same people.** The page that hands over a part has a switch, "Sync contacts". An app that has its key already asks for this alone, from its
settings. If the two marks differ, the page says that the other app has another key, and nothing is joined. Each app notes the yes for itself, and only what
both have noted counts. So you can turn it off in either app, at once and without the other. What the other app has stay there. The switch is only
in builds for tests until there is something that goes from one app to the other.

**An app that got its key in another way**, from the words or from another device, tells the other one to delete what it keeps for it. If the other one has a
key too, the app that asks also deletes what it keeps for that one. So once both have a key, neither keeps a part for the other. Nothing relies on this.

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
> Never type the key of a signing device into a phone.
> Back / **Open Allodial Key**

What the device gives doesn't stay on the device. Drive has its encryption key in memory while it's open, and Messages has the everyday branch. The device
keeps the words and what replaces a stolen phone. The page about it promises only that the words stay there.

### From a key on a phone to a device later

Drive used to say "A signing device keeps a key safer than a phone can, and you can move to one later". That leads people to type their old words into the
new device. It works, and it helps little. Whoever copied the words while they were on the phone still has them. The makers of hardware wallets say the same
about words from a program [7]. So the app offers a device before a key is made, and afterwards says that the key is a hot seed and that a move takes a new one.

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

> I'd like to write with you on Allodial Messages, where only the two of us can read along. In the app, choose "I have an invitation" and paste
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