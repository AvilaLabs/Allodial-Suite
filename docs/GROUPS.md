# Groups

A group is a conversation of up to 50 people in Allodial Messages. This document says how it works, what it protects and what it doesn't.
Section 11 says what is built and how it was tested. Nobody outside the project has reviewed it. It builds on
[MESSAGES.md](MESSAGES.md), which explains the host, the lane, the keys and the address book.


## 1. The idea

Every program at a host reads every block of the lane. A block that all members of a group can open therefore reaches all of them at once
and costs one slot, whether they are three or fifty. So the members share one key, and each of them gets a row of keys of their own from it
to write with. The key changes often. Whoever makes a new one writes it once for each member, all in one record.

The other ways to do it cost more here.

| | What it costs or lacks |
|---|---|
| Write to each member alone | 49 blocks for each text in a group of 50. At one block every ten seconds that is about eight minutes |
| A sender key for each member, given out in pairs | When somebody is removed, every other member has to give out a new one to all the rest |
| A tree of keys, as in MLS | It saves nothing at 50 people, and it needs somebody who puts all changes in one order. [RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html) leaves that to the server. Here the server must not know that there is a group |

A flat row of boxes instead of a tree has been [described before](https://eprint.iacr.org/2021/1407).

Everything is made of secp256k1, SHA-256, HMAC-SHA512 and ChaCha20-Poly1305, with the same helpers that two people use. There is no new
dependency.


## 2. The keys

**You in a group.** For each group you have two keys of your own, made the way they are made for a contact, under the name `chat/group/` and
eight letters drawn at random. The owner key can only be used with Allodial Key. The everyday key stays on the phone and signs what you write
in this group. The keys differ from group to group, so nobody can tell from them that you are in two groups. The name you go by can still
give it away.

**Box keys.** You also have a box key, which is fresh and belongs to no seed. New keys of the group are sealed for it. Your program replaces it
about once a day while it runs, and erases the old one after the group has used the new one.

**The group key.** Whoever makes a new one draws 32 random bytes `E` and a one-time key `e`. For each member, with box key `B`, the record holds

    box = E xor H("group-box", group, list, ECDH(e, B), e, B, place in the list)

and a hash of `E` next to them. `list` is the hash of everybody who is in the group, each with the number of their phone. The writer signs all of it.
A phone uses a key only if it knows the same people. If a box doesn't fit, only that member can't open the key, and they say so to the
others, who send them what they lack. Somebody who gives a bad box key only shuts themselves out.

From `E` each member gets the first key of a row. Every block takes the next step, and the step before is erased. Then `E` is erased too. Whoever has a row
can open what comes next in it and nothing that came before.

All members can work out all rows, so a block doesn't prove who wrote it. The signature in it does. A reader goes on in a row only after a block
that its writer signed as a whole, which is at least every sixteenth. So a member can't push somebody else's row ahead.

**When a new one is made.** Whenever somebody comes in, is out, or has a new phone. After an hour in which somebody wrote, and otherwise once a day. Any member's
program can do it. Each waits for a random time, so mostly only one does. If two do it at once, both keys work, and everybody goes on with the one
that has the later clock. Old keys are erased three days after a newer one.


## 3. Records

A block has 1024 bytes like all others, and the host can't tell it from random ones. It has a tag of 16 bytes, a random salt of 24, and the
sealed content. There is no other header, because the tag already says which group, whose row and which number.

A record is what a member writes. It says which member and which of their phones wrote it, its number, the time, and the start of the hash of the list
that the writer knew. The signature covers all this and a hash of the content. A long record is cut into slices, and each slice carries the hash of the next. So every slice
can be checked when it comes, and any member can pass on what another one wrote. They seal it anew in a row of their own. No
program puts the same bytes twice, because the host would see it.

**Numbers.** Each phone counts its records. A phone whose notes were put back to an older copy reads the whole lane before it gives a number to anything, so it
almost never uses one twice. If it does happen, both records are shown to everybody.

Words about the group, which section 4 explains, and new keys aren't counted. Each stands for itself, and the phones compare which ones they have.

**News.** About once an hour, and soon after something came, your program says what it has. For each member it names how many of their records arrived without a gap and a short
hash over them. It gives a hash over all the words it has about the group, names the last few of them, and says which keys it has and how far it has read. This is where "Delivered to 3 of 5" comes from. It goes out
in a slot that would otherwise carry random bytes.

**If the hashes differ,** the two phones compare the last records one by one, and what one of them lacks is sent. Both may have cleared away by then what
differs. After a day and up to four questions they stop asking. The app doesn't tell you about this, because neither phone can say which of the two lacks
something.

**What is missing is sent again.** If somebody's news show a gap, a member who has the record sends it, after a random pause so that not all do. It
doesn't have to be the one who wrote it. A record is only passed on under a key whose holders could all read it anyway. If there is none, it is sealed for the one
phone that lacks it. So nothing reaches a person who was removed, or an old phone that somebody else may have.

The same holds for a message of your own that waited, for instance because your phone was off. If the list has changed since you wrote it, it goes only to those who
were in the group then and still are. The others get only its hash. A phone that doesn't know the list that a record names asks for it, because
otherwise it can't tell for whom the record is. The name of a list is its hash, so nobody can hide a record from you by saying that it's from before you came.

If nobody has a record any more, it is skipped after two days, and the conversation shows that something is missing there. Records are kept until everybody has them and a day longer, at most
30 days after they came to the host. A message that disappears or is deleted doesn't stay longer because of that. Its text leaves the records at the same moment as the
conversation, and only its hash stays.

**Order.** Messages are sorted by their clock and then by their number, as between two people. Whoever has the same messages sees them in the same order.
A record or a word whose clock is more than 15 minutes ahead waits until then.


## 4. Who is in it

Nobody keeps the list of members. It follows from **words** that members sign. The first word starts the group, and its hash is the group's identity. Other
words add somebody, remove somebody, make somebody an admin or take that back, or say that their writer leaves or has a new phone. Some set the
name, the picture (6 KB), the description, the timer, what people may do, or the invitation link.

Every phone collects the words and works out the list from all of them, each time from the beginning. So two phones with the same words have the same
list, in whatever order they heard them. Nobody has to put the words in order, and there are no two versions to choose from. The host has no say. It can't
add anybody, because it can't sign.

A word names the word that gave its writer the right to say it, the one that brought the key it is signed with, and the last words of the same
writer that they stand by. Whoever ends somebody's right also names the last words of that person that still count, and how many of their records do.

**The rule.**

> The list is worked out from the top down. The one who started the group stands on top. Next are the admins they made, in the order in which they made
> them, then the admins whom those made, and so on. The words of each are looked at in this order. If somebody above has ended a person's right, only those
> of their words count that every such removal names. If they left, what they said up to then counts. If they have a new phone, what the new phone said
> counts, with everything that it stands by. An admin's word against somebody above them counts for nothing.

Everything that can end a right is said above it, so it is settled before anything that depends on it is looked at. A word that is dated back
isn't among those that a removal names, so it changes nothing.

**What follows from it.**

- A new phone says how many records of each older one count. If another phone in between said a smaller number, that one counts, also if
  the later phone never heard of it. So what somebody wrote with a phone that was replaced doesn't come back.
- An admin can remove members, and the admins below them. Whoever a removed admin had added by then stays in the group.
- Two admins can do things at the same time, and both count. If one of them was removed by somebody above at that moment, what they did then is undone, and
  the other admins see it in the conversation.
- Nobody can remove the person who started the group. If they turn bad, or their phone was stolen and can't be replaced, anybody can start again
  without them. That makes a new group and offers it to everybody else, and each has to say yes.
- **Whoever is out comes back only with a new card,** as if they were somebody new. Any admin can add them again.
- If more than 50 people are added at the same moment, the admins stay and then those who came first.

**Joining needs your yes.** You get the invitation in your conversation with an admin, with the name of the group and the names of its members. If you accept, your program makes
keys for this group and answers with a card, signed with them. The admin's program adds you with a new group key and sends you how the group is now. If several said yes by then, they
come in together with one key. You don't see what was written before you came. Whoever lets you in tells your phone from which record on you can read, and it has to believe that.

Only the phone that invited somebody knows who hasn't joined yet. It shows them on the page of the group, and can invite them again or cancel the invitation. A yes that comes after that doesn't count. Whoever says
no isn't shown as having said so. Until somebody joins, a message in the group is *Sent* and never *Delivered*.

If an old copy of the app's notes is put back that is from before you said yes, the keys you made then are gone. You say yes to the invitation again and
come in with a new card, and the program of the admin who invited you takes the old one out.

**By link.** An admin can open a link. Whoever uses it can ask to join, and an admin has to say yes. It ends after 14 days, or when an admin closes it. A link can't do anything
else. It doesn't connect a phone or a key.

**Everybody uses the same host,** because the app connects to one.

**Removing.** The removal goes out first, and right after it a new group key that the removed person doesn't get. Whoever has read both writes with the new key
from then on. Until a phone has read them, the removed person can still open what that phone writes. They get their removal and nothing that was said after it.

If the removal turns out not to count, because the admin who made it had been removed by somebody above at the same moment, the person is still in the group. The
admins below whom they stand are told, and can remove them again with one tap.

**Leaving.** One tap, and nothing has to be approved. Your phone signs that you leave, seals that and what was still waiting to go out, and erases the conversation and all keys of the
group at once. Only the sealed blocks stay until the host has them. Whoever reads your word stops writing to you at once.
Without a connection the conversation is erased at once too, and the rest follows as soon as your phone has read what is new.

The program of the next admin above you then confirms it, without asking anybody. If that one is away, others do it, each half an hour later. For somebody who
has nobody above them, the admins below confirm it. The confirmation makes it final, and it says how many of your records count. From then on a word of yours that is dated back
changes nothing, and you come back only if somebody adds you again. Until then your own new phone could still take it back.

- Somebody with your stolen phone can leave in your name. An admin can add you again.
- If the one who started the group leaves, or the last admin does, the app asks who should follow, and makes that person an admin first. If other admins are there, those who
  were made admins earlier stand above the new one. Whoever started the group can't be removed, so if they aren't trusted any more, it is better to start a new group.
- If no admin is left, the group goes on with the people who are in it. Nobody can be added or removed any more, and the app offers a new
  group with the same people.

**A new phone.** The address book has a second page of 64 KB for groups. It holds your place in each group and a secret under which you can ask there. Every phone
writes this page each hour, in a group or not, so the host learns nothing from it. A group that was made since the last page, or whose way back has
changed, isn't in it yet, and the app shows that on the page of the group. The new phone shows the group its new key, signed with both
owner keys by Allodial Key. One approval covers all groups and contacts, up to 256 of them. The first member's program that sees this answers with how the group is now, and a new group key is made
that the old phone doesn't get. The word that says this carries the whole signed row, about 17 KB, and every phone checks both signatures before the word counts. Your earlier messages aren't in the book, as between two people. So the new phone doesn't say that something is missing before the first thing it
gets from a member. Your own picture is on the page too, behind the groups, if there is room.

**When a phone hears nobody any more.** If half of the others were silent for a day, for example because an old copy of the app's notes was put back, the phone asks
at the door like a new one, with the key that it already has. If the answer names another group key than its own, it makes a new one and sends it through the
door, so that both sides have the same again. There are several doors, one for each time somebody came in, was out or got a new phone. If nobody answers at the last one for a day, the phone asks at an earlier one, because
those who are left may not know the last. What it hears is added to the words it has, and the list follows from all of them.

A phone that was off for longer than the host keeps blocks asks in the same way.

**What is thrown away.** Old pictures, and the cards of people who are out and never said anything, are erased after 30 days. Their hashes stay, so the list stays the same. All other words
are kept as long as the group exists.


## 5. Who is who

In a group you meet people who aren't your contacts, and anybody can choose any name.

- **Your contacts** appear with the name that you gave them. For this, each member sends 140 marks of 8 bytes. A mark is a hash
  over the secret that two contacts share, the group, and the member's key in it. Unused ones are random. Only your contact can tell that one of them is theirs.
  The others can't see whom you know, or how many.
- **Everybody else** appears with the name they chose, and it is marked as that.

To check somebody, you send them an invitation through the group that only their box key opens. If they accept, you have a conversation
between two, and compare the four words there or ask them to prove it. There are no four words for a whole group. They would show that everybody has
the same list, which the phones compare anyway, and not who the people are.

You trust whoever adds people. If an admin adds a stranger and says it is your friend, only somebody who has that friend as a contact will notice.


## 6. Files

A photo, a file or a voice message is stored once for everybody, sealed with a key that stands in the record.

Between two people, a large file is fetched only when you tap it, and the host sees which program fetches. In a group that would show which programs belong
together. So files in a group are always announced to everybody at the host, and all programs fetch them. That works up to 16 MB. A larger one is refused before anything is
sent. All programs together fetch at most 64 MB a day this way. When it is used up, the message goes out at once and the file waits until the next day.

The small preview inside the record has at most 2 KB, so that it goes out in a few blocks.


## 7. What works in a group

| | In a group |
|---|---|
| Text, replies, reactions, forwarding, effects, search | As between two people |
| Edit for an hour, unsend for 24 hours | As between two people. An altered app can keep the original |
| Photos, files, voice messages | Up to 16 MB |
| Disappearing messages | One timer for all. A message starts to count down when everybody has it, and after a day at the latest |
| Mentions | The record holds the member and not the name, so each reader sees the name they know. Only admins can mention everybody |
| Polls | 2 to 12 answers, one or several choices. A vote carries the hash of the poll, so nobody can be shown another question. Everybody sees who chose what. The one who asked or an admin can end it |
| Pins | Up to three on top for everybody |
| An admin deletes a message | It shows who deleted it |
| What people may do | Write, add people, change the name and picture, pin. Each can be limited to admins. At first only admins add people |
| Who has it | For each message, which members' phones have it. It doesn't say who has looked at it |
| Earlier messages for new members | No |
| Secret polls | No. The votes would have to be hidden from members and still be counted right |
| Who is typing, who has read it | No. Two people don't have it either |
| Games, calls, *Prove it* | Only between two people |


## 8. What the host learns

It sees when each program is connected, that each puts a block every so often, and the public notices of files. From the blocks it doesn't
learn that there is a group, how large it is, who is in it, or who writes. Four things need care.

- Somebody who watches for weeks sees which programs come and go at similar times. Groups don't change that.
- A notice for a file doesn't say for whom it is. The host sees that some program stored something and that all fetched it.
- A message in a group rings the bell of the host, so that it reaches phones that sleep. It is one ring for the whole group, with a block that
  goes to every phone on the host and looks like any other. Each phone finds out by itself whether it can open it. The host sees which connection rang, and so
  that something was written there, as it does with messages between two people. It doesn't see that it was for a group. Somebody who chose *Now and then*
  doesn't ring. Rings are at least 30 seconds apart, and further when nobody answers. The message goes through the common lane as well, so
  nothing depends on the ring.
- A member who works together with the host can match what somebody writes with the moment at which a program put a block. After enough messages they know which
  connection belongs to which member. One such member is enough for all others.


## 9. What it doesn't stop

- **A member can pass on everything.** They can also prove it, because records are signed. Between two people that isn't so. The signature shows
  that a key of this group wrote it, and not whose seed that key belongs to, unless that person shows it.
- **A stolen, unlocked phone** shows what is on it and can write in your name until your new phone is known to the group, or an admin removes you.
- **A new phone takes a moment to be known.** Its word is about twenty blocks long. Until a member has all of them, what they write can still be read with the old phone.
- **The door answers on the signature on the curve alone.** A knock is one block and has no room for the other one. Whoever breaks the curve, and knows the door, gets
  the answer: who is in the group, its name and picture, and how many messages each one wrote, but no key that opens a message. They can't take your place in the list, because the word for that needs both signatures.
- **Keys that were copied without your knowledge** open what is written until a new group key was made after your next new box key. That takes about a day. If the
  thief also signs with your everyday key, it lasts until you replace the phone.
- **Somebody who was removed** reads what is written by phones that haven't heard of it.
- **An admin who was removed** loses what they did at the same moment. If they had just removed somebody, that person is in the group again until another admin
  removes them.
- **The host can hold back blocks,** from all or from one. Your phone sees that somebody hasn't answered for long, and can't tell whether they are away or cut off.
- **A former admin with an altered app** can date a message back to when they were one, up to the number of records that their removal counts. It is shown with the rights they had then. They can't
  change the group that way.
- **An admin can flood the group with words.** All phones keep them, and there is no limit. Two phones that heard different words first would each stop at another place, and then their lists would
  differ. An admin above the one who does it, or a new group, ends it. Somebody who was removed can do the same for up to three days, as long as the old keys are still taken, though none
  of their words count.
- **A stolen phone** can also leave the group in your name. If it belongs to the person who started the group and an admin confirms that, they come back only as a member or as an admin like others.
- **Whoever started the group and left** can come back with a new phone as long as nobody has confirmed it, and with the help of an admin at any time.
- **An admin who removes somebody** says which of their records still count, and can leave out the last ones.
- **A member who lies** can send two records with one number. Everybody sees both, up to 64 for one member. Beyond that phones can differ in what they show of that
  member, and not in what others wrote. A lie also costs everybody a few blocks. By naming a wrong hash they can make the others ask for a day,
  three times for each phone of a person.
- **Two copies of one phone.** If an old copy of the app's notes is put back, the phone can write two records with one number, and everybody sees both. When it
  hears that the others have something else under its numbers, it sends what it wrote again under new ones, for those who came into the group after the
  old number or have cleared it away. That can take until every member was heard. If the phone is replaced before that, somebody can end up without
  one of the two, and the app doesn't show that anything is missing.
- **What you wrote after an old copy** of the app's notes was made comes back from the others, if they still have it. A day after everybody had it, they clear
  it away for sending. It stays in their conversations, and yours says that something is missing.
- **The last message of somebody who was removed** can be lost on the way, because nobody sends it again. The others see that something is missing.
- **A member can say that a message was deleted** to somebody who doesn't have it yet. That phone goes on asking the others for a day.
- **Somebody who was removed** still knows the last door of the group for a while, where phones ask for the way back. There they can learn that a member got a new
  phone, and not which messages or words came after. They can also answer there with an old set of words. A phone that asks adds up all answers it gets, so this only delays it.
- **A new phone doesn't bring the old messages with it.** It gets those that others still pass on, and not always what was done to them, like reactions and votes.
- **The member who lets a phone back in may not have everything.** If they joined a short while ago, or have a new phone themselves, they don't know of what was
  written just before that, and the phone they let in doesn't hear of it either. Such members wait 15 minutes, so that somebody else can answer first.
- **A deleted message stays deleted,** even if the one who deleted it turns out to have been a thief with an old phone. The text is gone from every phone that heard
  of it. Reactions, votes and pins of such a phone are undone. A phone that hears of the deletion only after it stopped counting keeps the message.
- **An invitation hangs on the one who sent it.** If they lose their phone after you said yes and before you got the keys, their new phone or another member has to
  invite you again.
- **All phones lost at once.** A new phone is let back in by a member whose phone still works. If there is none, the group is gone, and somebody has to start a
  new one. If the only door that somebody knows is on phones that are gone, they have to be invited again.
- **Each new phone adds about 17 KB** to what a group keeps and to what somebody new has to fetch.
- **A group with very many words** takes long to join. They come through the conversation with whoever invites you, about 150 blocks for 1,000 of them.
- **Somebody who records everything today** and has a quantum computer one day could open the groups. Two people who met in person mix in a secret that such
  a computer doesn't give away. A group has none.


## 10. Known attacks on other messengers

| Attack | Where it was found | Here |
|---|---|---|
| The server adds a member | WhatsApp in [2018](https://eprint.iacr.org/2017/713) and [2025](https://eprint.iacr.org/2025/794), Matrix in [2022](https://eprint.iacr.org/2023/485.pdf) | A word needs a member's signature, and all phones check it |
| An outsider writes into the group | Signal in [2018](https://eprint.iacr.org/2017/713), for those who knew the group's number | A record counts only if its writer was in the list |
| A removal is replayed or undone | Threema in [2018](https://eprint.iacr.org/2017/713), since repaired | Whoever was removed comes back only with a new card, and old words change nothing |
| Receipts are forged | The [same paper](https://eprint.iacr.org/2017/713) | News are signed |
| A stolen sender key works for a long time | [2023](https://eprint.iacr.org/2023/1385) | A new group key after an hour of use, for all rows at once |
| A member breaks the group with a change that only some can open | MLS, [RFC 9420, section 16.12](https://www.rfc-editor.org/rfc/rfc9420.txt) | Words can be read without the new key, and any member can make another one |
| Merging sets the group back | Matrix, [2025](https://matrix.org/blog/2025/08/project-hydra-improving-state-res/) | Nothing is merged. The list follows from all words, from the top down |
| Different messages or polls for different members | [2026](https://arxiv.org/abs/2607.27510) | One block for all, votes tied to a hash, and phones compare what they have |


## 11. What is built

Everything above is in the app. Nobody outside the project has reviewed the
design or the code.

**How it was tested.** Three kinds of tests run without a phone.

- *The rule of section 4* gets every small case, in which a few words are said at the same moment, in every order in which they can arrive. It also gets 1500 random histories in
  which admins do things at the same time, phones are away or replaced, and people who are out say whatever they like, dated back as they like. All phones have to end with
  the same list, and nothing that somebody says who is out may change it. Each part of the rule is taken out once, and the test has to notice.
- *The keys and records* go through small worlds of 3 to 10 people. The host loses blocks, hides them from some, shows old ones again and alters them. Programs stop at any
  moment, get old notes back, or are off for 1, 29 and 31 days. Phones are replaced. People join and leave at the same moment. In some worlds a member
  lies, somebody who was removed goes on writing with an altered app, or a thief does the same with a phone that was replaced. At the end all have to have the same
  messages in the same order. Nobody may have read what wasn't for them. A simulated thief tries every key they ever had on every block.
- *Whole programs* with five people do everything in the table of section 7, once on a calm day and then with the same trouble.

**How large and how fast.** This was measured with the optimized program on a laptop, not on a phone. After about 1,000 words in one group the notes about the list take 174 KB. Checking all
signatures takes 0.4 seconds. It happens once, when the words come. Opening the group from the phone's own notes takes 10 ms, because nothing is checked again, and working out
the list takes 3 ms.

**What wasn't tested.** No group has run between real phones, or over days in real time. How much battery and data it needs isn't measured.
