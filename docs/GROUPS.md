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

    box = E xor H("group-box", group, change, ECDH(e, B), e, B, place in the list)

and a hash of `E` next to them. The writer signs all of it. If a box doesn't fit, only that member can't open the key, and they say so to the
others, who send them what they lack. Somebody who gives a bad box key only shuts themselves out.

From `E` each member gets the first key of a row. Every block takes the next step, and the step before is erased. Then `E` is erased too. Whoever has a row
can open what comes next in it and nothing that came before.

All members can work out all rows, so a block doesn't prove who wrote it. The signature in it does. A reader goes on in a row only after a block
that its writer signed as a whole, which is at least every sixteenth. So a member can't push somebody else's row ahead.

**When a new one is made.** With each change of the list. After an hour in which somebody wrote, and otherwise once a day. Any member's
program can do it. Each waits for a random time, so mostly only one does. If two do it at once, both keys work, and everybody goes on with the one
that has the later clock. Old keys are erased three days after a newer one.


## 3. Records

A block has 1024 bytes like all others, and the host can't tell it from random ones. It has a tag of 16 bytes, a random salt of 24, and the
sealed content. There is no other header, because the tag already says which group, whose row and which number.

A record is what a member writes. It says which member and which of their phones wrote it, its number, the time, and the last change that the writer
knew. The signature covers all this and a hash of the content. A long record is cut into slices, and each slice carries the hash of the next. So every slice
can be checked when it comes, and any member can pass on what another one wrote. They seal it anew in a row of their own. No
program puts the same bytes twice, because the host would see it.

**Numbers.** Each phone counts its records. A phone whose notes were put back to an older copy reads the whole lane before it gives a number to anything, so it
almost never uses one twice. If it does happen, both records are shown to everybody.

Changes of the group and new keys aren't counted. Each stands for itself, and the phones compare which ones they know.

**News.** About once an hour, and soon after something came, your program says what it has. For each member it names how many of their records arrived without a gap and a short
hash over them. It names the last change it knows, which keys it has, and how far it has read. This is where "Delivered to 3 of 5" comes from. It goes out
in a slot that would otherwise carry random bytes.

**If the hashes differ,** the two phones compare the last records one by one, and what one of them lacks is sent. Both may have cleared away by then what
differs. After a day and up to four questions they stop asking. The app doesn't tell you about this, because neither phone can say which of the two lacks
something.

**What is missing is sent again.** If somebody's news show a gap, a member who has the record sends it, after a random pause so that not all do. It
doesn't have to be the one who wrote it. A record is only passed on under a key whose holders could all read it anyway. If there is none, it is sealed for the one
phone that lacks it. So nothing reaches a person who was removed, or an old phone that somebody else may have.

The same holds for a message of your own that waited, for instance because your phone was off. If the list has changed since you wrote it, it goes only to those who
were in the group then and still are. Somebody who joined in between sees that there was something, and not what.

If nobody has a record any more, it is skipped after two days, and the conversation shows that something is missing there. Records are kept until everybody has them and a day longer, at most
30 days. A message that disappears or is deleted doesn't stay longer because of that. Its text leaves the records at the same moment as the
conversation, and only its hash stays.

**Order.** Messages are sorted by their clock and then by their number, as between two people. Whoever has the same messages sees them in the same order.
A record or change whose clock is more than 15 minutes ahead waits until then.


## 4. Who is in it

Changes form a chain. Each one is signed and names the one before it by its hash. The first starts the group, and its hash is the group's identity. A
change adds a member, removes one, makes somebody an admin or takes that back, says that somebody left or has a new phone, or sets the name, the
picture (6 KB), the description, the timer, what people may do, or the invitation link.

A phone takes a change only if its writer was allowed to make it according to the changes before it. The host has no say. It can't add
anybody, because it can't sign.

**Two changes at once.** The chain then has a fork, and all phones have to choose the same side without asking anybody.

> The side counts on which the most senior person has written. The one who started the group comes first, then the admins in the order in which they
> became admins, then the others in the order in which they joined. If it is the same person on both sides, their newer key counts, then the later
> clock, and then the smaller hash. A member's own word that they leave goes above everything else that the same key wrote.

A change on the side that lost is made again on the other by the program that made it, if it still makes sense. For most changes that holds
for a day. A removal, or taking an admin's rights away, is kept in mind until every member is known to have it, for at most 30 days. Whoever finds that they aren't
in the list any more asks once more, since another side may win.

The order in the lane doesn't decide, because anybody can put a block into yesterday's lane, and the host can hold blocks back. Somebody who was
removed could write a change that looks older than their removal. It doesn't help them, since the removal was written by somebody more senior.

**What follows from it.**

- An admin can remove members, and those admins who became one later.
- Nobody can remove the person who started the group. If they turn bad, or their phone was stolen and can't be replaced, anybody can start again
  without them. That makes a new group and offers it to everybody else, and each has to say yes.
- If the last admin leaves, the one who has been in the group longest becomes admin.
- Phones look back at most 64 changes. A phone that was away for more changes than that has to be invited again.

**Joining needs your yes.** You get the invitation in your conversation with an admin, with the name of the group and the names of its members. If you accept, your program makes
keys for this group and answers with a card, signed with them. The admin's program adds you with a new group key and sends you how the group is now. If several said yes by then, they
come in together with one key. You don't see what was written before you came. Whoever lets you in tells your phone from which record on you can read, and it has to believe that.

If an old copy of the app's notes is put back that is from before you said yes, the keys you made then are gone. You say yes to the invitation again, and
the program of the admin who invited you replaces your old entry in the list with the new one.

**By link.** An admin can open a link. Whoever uses it can ask to join, and an admin has to say yes. It ends after 14 days, or when an admin closes it. A link can't do anything
else. It doesn't connect a phone or a key.

**Everybody uses the same host,** because the app connects to one.

**Removing.** The removal and the new group key are in the same record. Whoever has read it writes with the new key from then on. Until a phone
has read it, the removed person can still open what that phone writes. They get their removal and no change after it.

**Leaving.** Your program says so in a signed change, and everybody stops counting you in. A new key is made by the next member's program that is
awake. On your phone the conversation is erased at once, and the keys of the group about a day after the others know. If that change loses to another one made at the same moment, your program says it again. It stays around for up to three days for that. If it
is gone by then, an admin's program takes you out a day later, because everybody has your signed word that you left. Nobody can do that for the person who started the group. If
their word was lost and their program is gone, they stay in the list.

**A new phone.** The address book has a second page of 64 KB for groups. It holds your place in each group and a secret under which you can ask there. Every phone
writes this page each hour, in a group or not, so the host learns nothing from it. The new phone shows the group its new key, signed with the
owner key by Allodial Key, one approval for each group. The first member's program that sees this answers with how the group is now, and a new group key is made
that the old phone doesn't get. Your earlier messages aren't in the book, as between two people.

**When a phone hears nobody any more.** If half of the others were silent for a day, for example because an old copy of the app's notes was put back, the phone asks
at the door like a new one, with the key that it already has. If the answer names another group key than its own, it makes a new one and sends it through the
door, so that both sides have the same again. Whoever asks names a change that the answer has to contain. If nobody answers for a day, it names an earlier one, because
those who are left may not know the last. What it hears is only added to the changes it has, and the rule above decides which side counts.

A phone that was off for longer than the host keeps blocks asks in the same way.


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
learn that there is a group, how large it is, who is in it, or who writes. Three things need care.

- Somebody who watches for weeks sees which programs come and go at similar times. Groups don't change that.
- A notice for a file doesn't say for whom it is. The host sees that some program stored something and that all fetched it.
- A member who works together with the host can match what somebody writes with the moment at which a program put a block. After enough messages they know which
  connection belongs to which member. One such member is enough for all others.


## 9. What it doesn't stop

- **A member can pass on everything.** They can also prove it, because records are signed. Between two people that isn't so. The signature shows
  that a key of this group wrote it, and not whose seed that key belongs to, unless that person shows it.
- **A stolen, unlocked phone** shows what is on it and can write in your name until your new phone is known to the group, or an admin removes you.
- **Keys that were copied without your knowledge** open what is written until a new group key was made after your next new box key. That takes about a day. If the
  thief also signs with your everyday key, it lasts until you replace the phone.
- **Somebody who was removed** reads what is written by phones that haven't heard of it.
- **Two admins at once.** If one removes somebody while a more senior one changes something else, the removal can lose and is made again a little later. Until then
  that person reads on.
- **The host can hold back blocks,** from all or from one. Your phone sees that somebody hasn't answered for long, and can't tell whether they are away or cut off.
- **A former admin with an altered app** can date a message back to when they were one. It is shown with the rights they had then. They can't change the group that way.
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
  phone, and not which messages or changes came after.
- **A new phone doesn't bring the old messages with it.** It gets those that others still pass on, and not always what was done to them, like reactions and votes.
- **The member who lets a phone back in may not have everything.** If they joined a short while ago, or have a new phone themselves, they don't know of what was
  written just before that, and the phone they let in doesn't hear of it either. Such members wait 15 minutes, so that somebody else can answer first.
- **A deleted message stays deleted,** even if the one who deleted it turns out to have been a thief with an old phone. The text is gone from every phone that heard
  of it. Reactions, votes and pins of such a phone are undone. A phone that hears of the deletion only after it stopped counting keeps the message.
- **An invitation hangs on the one who sent it.** If they lose their phone after you said yes and before you got the keys, their new phone or another member has to
  invite you again.
- **All phones lost at once.** A new phone is let back in by a member whose phone still works. If there is none, the group is gone, and somebody has to start a
  new one. If only the last change is on phones that are gone, whoever names it has to be invited again.
- **Somebody who records everything today** and has a quantum computer one day could open the groups. Two people who met in person mix in a secret that such
  a computer doesn't give away. A group has none.


## 10. Known attacks on other messengers

| Attack | Where it was found | Here |
|---|---|---|
| The server adds a member | WhatsApp in [2018](https://eprint.iacr.org/2017/713) and [2025](https://eprint.iacr.org/2025/794), Matrix in [2022](https://eprint.iacr.org/2023/485.pdf) | A change needs a member's signature, and all phones check it |
| An outsider writes into the group | Signal in [2018](https://eprint.iacr.org/2017/713), for those who knew the group's number | A record counts only if its writer was in the list |
| A removal is replayed or undone | Threema in [2018](https://eprint.iacr.org/2017/713), since repaired | Every change names the one before it by its hash |
| Receipts are forged | The [same paper](https://eprint.iacr.org/2017/713) | News are signed |
| A stolen sender key works for a long time | [2023](https://eprint.iacr.org/2023/1385) | A new group key after an hour of use, for all rows at once |
| A member breaks the group with a change that only some can open | MLS, [RFC 9420, section 16.12](https://www.rfc-editor.org/rfc/rfc9420.txt) | Changes can be read without the new key, and any member can make another one |
| Merging sets the group back | Matrix, [2025](https://matrix.org/blog/2025/08/project-hydra-improving-state-res/) | One side of a fork counts as a whole |
| Different messages or polls for different members | [2026](https://arxiv.org/abs/2607.27510) | One block for all, votes tied to a hash, and phones compare what they have |


## 11. What is built

Everything above works in the library that the app is made of. The app has no screens for groups yet. Nobody outside the project has reviewed the
design or the code.

**How it was tested.** Three kinds of tests run without a phone.

- *The rule of section 4* gets 1500 random histories in which admins change things at the same time, phones are away or replaced, and
  people who were removed hang changes in wherever they like. All phones have to end with the same list, without a change that its writer wasn't allowed to make. Each part of the
  rule is taken out once, and the test has to notice.
- *The keys and records* go through small worlds of 3 to 10 people. The host loses blocks, hides them from some, shows old ones again and alters them. Programs stop at any
  moment, get old notes back, or are off for 1, 29 and 31 days. Phones are replaced. People join and leave at the same moment. In some worlds a member
  lies, somebody who was removed goes on writing with an altered app, or a thief does the same with a phone that was replaced. At the end all have to have the same
  messages in the same order. Nobody may have read what wasn't for them. A simulated thief tries every key they ever had on every block.
- *Whole programs* with five people do everything in the table of section 7, once on a calm day and then with the same trouble.

FIGURES

**What wasn't tested.** No group has run between real phones, or over days in real time. How much battery and data it needs isn't measured.
