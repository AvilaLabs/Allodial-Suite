# Allodial Keyboard

This is a keyboard for Android. It has no permission to use the internet, so Android doesn't let it open a connection. Android doesn't stop an app
from handing something to another app, though. This one gives what you type only to the app that you type in, which its code shows. Section 6 has what was
measured and how, and section 7 has what is missing. Nobody outside the project has reviewed it.


## 1. What a touch means

Your thumb covers the key while you hit it, and about one touch in ten lands beside the key you wanted when you type fast. A keyboard that writes
the key under the touch feels broken, however well it is drawn. So the touch isn't taken as a key here. It is taken as a point, and the point says
how likely each letter is.

Every letter has a cloud around it that says where touches for it come down. In the beginning it is the same for everybody, a little below the
middle of the key and round. As you type, each letter's cloud moves to where your own touches for it land and takes their width. Between two keys,
the letter that is likelier after the letters before it wins. In the middle of a key, that key always wins, so you can write anything you like.

The letter stands in the field as soon as the finger comes down. The whole word is worked out again with each touch, from all the points in it.
The program keeps the 220 best ways to read them, and each may have a letter left out, one too many, two in the wrong order, a wrong vowel or a
missing space. What counts is how far the points are from the letters, and how likely the word is after the two before it.

When you press space, the likeliest word takes the place of what stands there if it is likelier by a clear margin. The margin is larger for short
words and for what is a word already. The word in the middle over the keys is always the one that a space gives. If you didn't want it, one step
back brings your own letters back, and the keyboard leaves that word alone from then on.

Some things are never corrected. Those are fields for passwords, for addresses of pages and people, and fields that ask for no suggestions. A piece
of an address or a code inside other text is left alone too, and so is anything with a digit in it.


## 2. Gliding

You can draw a line through the letters of a word without lifting the finger. The line is brought to twenty points and compared with the ideal line
of every word that begins and ends near it. The best of those are looked at closely, letter by letter, with how far the line passes from each
letter and how much of the line no letter explains. The words before it count here as well. The line follows the finger from the positions that the
screen reports between two frames, and the word shows over the keys while you draw.

A step back right after a glide takes the whole word away. The two other words over the keys are the next best.


## 3. What happens under the finger

A key is drawn pressed, felt and heard when the finger comes down and not when it leaves. Its stone rises on a short spring, and the first frame
after the touch already shows it halfway up. Nothing that moves is waited for. If you turn off motion for the whole phone, it stands still here too.
If a second finger comes down before the first one has left, the first is settled at once, so fast typing with two thumbs doesn't lose letters or
their order.

- Hold a letter for its accents and for a sign. Slide to the one you want.
- Hold delete, and it gets faster and then takes whole words.
- Slide on the space bar to move the cursor.
- Hold shift while you type for capitals, or slide from shift to one letter. Press it twice to keep capitals on.
- Slide from `?123` to a sign to write that one and be back at the letters. A space after a sign goes back too.
- Two spaces make a period. A period, comma, question or exclamation mark after a space goes to the word it belongs to.
- Hold the comma for the settings and for a smaller keyboard at one side for one hand.

₿ is where other keyboards have the dollar sign. Hold it for the dollar and other currencies. If you want another one there, choose it under "Money
sign" in the settings, and ₿ is behind that one.

There is a sign for sats as well, before the cent on the second page of signs and when you hold ₿. In our apps it's a slanted S in a ring that stands
high after the number, as in 16,000Ⓢ. What the key writes is the circled S of Unicode, U+24C8, so another app shows a plain Ⓢ there. Nobody has agreed on a
sign for sats yet, and this one is ours. `keyboard/data/sats.py` draws it into the Inter font.

The small signs in the corners of the letters are off in the beginning, and you can turn them on in the settings. There you can also give the ground
under the keys a tint, or let it take the colors that your phone has from its wallpaper.


## 4. What it keeps

It learns the words you use, which of them follow each other, and where your fingers land. It also keeps the emoji you used lately. That is all, and
it stays in one file on the phone. You can read the words in the app, forget single ones, switch learning off, or delete everything together with
its key. The file is left out of backups.

The file is sealed with ChaCha20-Poly1305, with new random bytes each time it is written. Its key isn't stored anywhere. The phone's key store holds
another key, for HMAC-SHA256, that can't be taken out of it, and the key of the file is worked out from that one each time it is needed. If the phone
has a chip of its own for keys, the one in the key store is made there. From Android 15 on, it only works while the phone is unlocked. On older versions
it works whenever the phone was unlocked once since it was started, because keys that ask for an unlocked phone could get lost there.

If one bit of the file has changed, if it comes from another phone, or if its key is gone, the file isn't opened. The keyboard goes on without it, says so in
the app, learns nothing, and leaves the file as it is until you delete it. What it can't notice is an older copy of the same file that somebody puts
back in its place. While the phone is unlocked, whoever controls the system itself can read what is learned, as they can read all you type.

It never learns

- in a field for a password, or one where the app asks for that, as private tabs do,
- anything with a digit in it, so no card and no phone number,
- the words of a key for bitcoin. Words from that list are counted, and if four come in a row or seven stand among twelve, nothing around them is
  learned. A word waits until eleven more have come before that is decided. If a field holds nothing but words from the list, as on a page with a
  field for each, none is learned.

An ordinary sentence can have four such words in a row by chance. It isn't learned then, which costs little. A key that you write in some other way,
as with other words between, isn't recognized.

A lock over the keys shows that nothing is learned in this field. The keyboard also works before you have unlocked the phone for the first time after it was
started, since that is when you may have to type its password. The file can't be opened then, and nothing is learned.

A keyboard sees all you type, and you have to trust its code. Android tells you this when you switch one on. What you can check yourself is the list
of permissions, which has only the one for vibration.


## 5. How it is built

| Part | What it does |
|---|---|
| `keyboard/core` | everything about words and touches, in Rust, without any dependency |
| `keyboard/phone` | what is drawn and touched, and the text in other apps, in Java, without any library |
| `keyboard/data` | the words, where they come from, and the programs that count them |
| `keyboard/compare` | an app that types on any keyboard in an emulator |

The words lie in one file of 8.6 MB that is mapped and never unpacked. It has 161,000 words as a tree, 335,000 pairs and 206,000 rows of three,
each with its cost as a byte or a few bits. [Its sources](../keyboard/data/SOURCES.md) are named with their licenses there and in the app.
Insults are in it so that they aren't changed when you type them, and they are never offered.

`Panel` is a plain view that needs a connection to a field and nothing from the service around it. So the same keyboard can stand inside another
app, which uses it through `Inside`. [Allodial Messages](MESSAGES.md) is built with it from these same files. What it learns there stays in the storage
of that app, and neither of the two knows what the other one has learned.

To build it, you need the Android SDK, the NDK and Rust.

```
keyboard/phone/build.sh phone
```


## 6. What was measured

### Typing, in a simulator

`measure type` lets people who don't exist type real sentences. A touch is spread around its key until as many touches miss as papers have
counted for people. Everybody has a habit of their own, each thumb and each key its own offset, and letters are left out, doubled and swapped too.
`people.rs` has the numbers and names the papers. Three kinds of people type, and how many letters they get wrong is in the table. The calm ones
are close to what was measured for two thumbs on a large phone, and the fast ones to people who hurry on a small one. The careless ones are worse
than any of the papers.

Nothing was set with the sentences below, and none was counted for the language. The first kind was written on phones at work, 1,149 sentences with many
names and abbreviations. The second is 1,083 everyday sentences. Each was typed by three sets of people.

| Sentences | People | Letters wrong | Words wrong as typed | Words wrong after correction | After learning | Right words damaged |
|---|---|---|---|---|---|---|
| from work | calm | 4.97 % | 20.38 % | 2.87 % | 2.72 % | 0.35 % |
| from work | fast | 11.62 % | 39.22 % | 6.04 % | 5.48 % | 0.32 % |
| from work | careless | 17.84 % | 52.37 % | 10.14 % | 8.83 % | 0.36 % |
| everyday | calm | 5.00 % | 21.16 % | 2.05 % | 1.95 % | 0.07 % |
| everyday | fast | 11.75 % | 40.18 % | 4.64 % | 3.96 % | 0.07 % |
| everyday | careless | 17.97 % | 53.59 % | 8.46 % | 6.91 % | 0.07 % |

"Letters wrong" counts the touches that came down on another key than the one that was meant. For "after learning", each person writes 230 sentences
in a row and the keyboard starts out knowing nothing about them. It learns on the way, and the person takes back every wrong word. All 230 count,
the first ones too. The people aren't the same as in the column before. "Damaged" is the share of words that stood there right and were changed when
space was pressed, without learning. Nearly all of those are names and abbreviations that the list doesn't have. They are about 2 % of the words
from work, and between 11 and 15 % of them were changed.

A touch took 0.2 ms to work out in the middle and less than 1.1 ms in 95 of 100 cases, on a laptop that was busy with other work. One in a
thousand took longer than 27 to 104 ms there, depending on the row. How long it takes on a phone hasn't been measured.

### The next word

After a space, the next word was the first one offered in 16 % of the cases and among the three in 26 % for the sentences from work, and 20 % and
33 % for the everyday ones.

### Gliding

These are 2,876 words that real people glided on phones for the open collection of swipe.futo.org. None of them was used to set anything.

| | First | Among three |
|---|---|---|
| with the words before it | 88.7 % | 92.8 % |
| the word alone | 85.9 % | 92.2 % |

The best that is published for that collection is a neural network with about 93 to 94 % first and 98 % among three, on its own choice of words from it,
so the two can't be compared to the point. This keyboard is clearly behind. Working out a line took 5 ms in the middle, and 56 ms in 95 of 100
cases, on the same busy laptop.

### Next to another keyboard

The keyboard that comes with Android's open source code runs in the same emulator, so both could be given the same touches. These are 120 of the
sentences from work, 40 for each kind of people, with 3,278 touches. Where a touch lies on its key was the same for both. Each keyboard started
without having learned anything, and names that it couldn't know counted as wrong for both.

| People | Words | This keyboard | The one of Android's open source code |
|---|---|---|---|
| calm | 267 | 3.0 % wrong | 14.2 % wrong |
| fast | 269 | 9.7 % wrong | 24.5 % wrong |
| careless | 278 | 15.5 % wrong | 36.0 % wrong |

This one did better in 64 sentences, the same in 52 and worse in 4. With every touch in the middle of its key, both got all of the first 20
sentences right, so no touch was lost on the way.

Three things have to be said about this table. The people were made with the same idea of a touch that this keyboard works with, which helps it. The
other keyboard is an old one and not the Gboard that most phones come with, and nothing here says how this one compares with that. And the keys of
this one are lower, 54 dp against 63, so on a real phone the same thumb would likely miss them a little more often.

`compare/compare.py` does this again.

### From the touch to the screen

The app has a page that shows how long it takes from the touch until the frame with the pressed key is drawn. Hold the version number under "About"
to open it. It hasn't been read on a phone yet.

In the emulator, the letter and what is offered were worked out in 0.4 ms in the middle, and in 95 of 100 cases within 5 ms in one run and 14 ms in
the other. The whole way to the drawn frame took 134 ms and 261 ms in the middle there. An emulator without a graphics chip on a busy laptop
says nothing about a phone with that, but it can compare two keyboards. Typing fast, this one recorded a frame in 0.47 and 0.52 ms in the middle and
the other one in 0.67 and 0.70 ms. While gliding, it was 0.23 and 0.30 ms against 0.48 and 0.66 ms. In the slowest 5 of 100 frames neither was
always ahead.


## 7. What is missing

- Only English (US). The words, the pages of keys and the tests are laid out so that others can follow.
- No voice input, no clipboard, and no way to write by hand.
- The numbers for touches come from people who don't exist. The clouds for everybody are guesses from papers until enough people have
  typed the twenty sentences.
- No key is made larger or smaller by a model of the thumb, and the angle of the touch isn't used.
- Correction looks only back, at two words. It doesn't go back to change a word before the last one.
