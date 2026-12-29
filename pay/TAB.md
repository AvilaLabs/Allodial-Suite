# The tab between two people

The rules are built in `pay/core` and tested there with test coins (section 8). There are no pages for it yet. It adds to the wallet in `pay/`, which docs/PAY.md describes. Nobody outside the project has reviewed it.

A tab is a list that two people keep together. It says who owes whom, and it never moves money. One of them settles with an ordinary payment, which they confirm themselves. So the worst that can go
wrong with a tab is a wrong number, or a friend who doesn't pay.


## 1. How it works

Each of the two has a **row**. Only you add to yours, and nothing in it is ever changed or taken out. Both phones have both rows, and both work out the sum from the two rows and the chain. There is no
stored sum, no "paid" flag, and no phone that is in charge.

| In a row | What it says |
|---|---|
| Limit | "I'm fine with up to so much, each way" |
| Line | "You owe me 6,200, for lunch", or "I owe you 6,200" |
| No, Yes | "I don't agree to that line", and "I do after all". It can be about a line of either person |
| Gone through | "I've been through both lists up to here." Your phone writes it when you settle |

The rules are these.

1. A tab is open when both rows have a limit. The smaller one counts. So it takes both to raise it, and either one can lower it. What makes the sum smaller can always be written, so two people can call it even with a limit of zero.
2. **A line counts as long as neither of you says no to it.** Each person's last word about a line counts. A line that somebody said no to stays visible, crossed out, with the name.
3. After "gone through" you can't say no any more to what was in the lists before. This binds only the one who wrote it.
4. **A payment for the tab counts like a line,** with the amount that is really in the transaction, as long as the transaction is in a block. It isn't tied to certain lines.

The rules never ask which of two things came first when they were written by different people. That is why it doesn't matter when something arrives. As soon as both phones have the same rows they have the same sum.


## 2. Cases

**Both write at the same time.** Both lines count. If you both wrote down the same lunch, it is there twice. The app should notice when the amount and the direction are the same and the lines came close together, and ask if it is the same thing.

**One phone is off for weeks.** You go on writing. Your lines say that the other one hasn't seen them yet. You can settle too, since the payment doesn't need the other phone. When it comes back it takes the lines and finds the payment.

**Somebody denies a line.** They say no, and it stops counting on both phones at once. You see who did it and when. The program doesn't decide who is right. You can talk, write another line, or stop having a tab with this person.

**Over the limit.** Your own program doesn't write a line that goes over it. Two lines that cross can still go over it together. Then both count, and the page says by how much it is over. We don't drop such a line,
because the two phones could then drop different ones.

**A line can't be paid any more because it is too small.** Below 330 satoshis nothing can be sent, and with a high fee a small rest isn't worth it. Whoever has money to come can write "I owe you 120" and call it even.

**A lost phone.** The new phone asks the other one, which gives both rows back. Your phone knows your own lines again (section 4). Until the answer is there you can't settle or begin a tab with this person, since there may be one that the phone doesn't know of. You can pay as usual.

**An old copy of the notes comes back.** Then your row is shorter than the one your friend has, and your phone takes the longer one. If you had already written something new on the old copy, the row your friend has comes first, and your new lines are put at its end. Each line has a
number of its own, so none counts twice.

**Both lose their phones at once.** The rows are gone. Each phone has only the sum in its own sealed list at the server. Then a new tab begins with it, once both have said the same number.

**A row is full.** The same way leads to a new tab. One of you says how much is left, and the other one says the same or another number. Only when both have said the same, the new tab counts and the old one is over. That needs every payment for the old one to be settled or gone. Whoever has said a number writes nothing more on the old tab, since it would change the number. Neither can change it alone
afterwards. If one of the two forgets that by an old copy that nobody notices, and writes on the old tab, that line stays on the old tab and counts for nothing.


## 3. Settling

You tap *Settle*. The app shows the lines that the other one wrote and you haven't looked at yet, then the sum and the fee. You touch the sensor. If another line has come since the page was shown, nothing is paid and it is shown again. In one step your phone writes down the signed transaction, the payment, and "gone through" in your row. Then it lets them out.

**That it counts once** comes from three things.

- *The payment says from the start what it is for.* That is nothing, one request, or the tab. The phone that gets it keeps the first answer for good. So nobody can say later that the money for the concert tickets was for the tab.
- *It has one number,* also when it is replaced by a version with a higher fee. All versions belong to the same payment, and at most one of them can be in a block.
- *Whether it counts is looked up in the chain each time.*

| What happens | The tab |
|---|---|
| On its way | You still owe it. The page says that it is being settled, and *Settle* is gone for that amount |
| In a block | It counts |
| The fee is raised | Nothing changes. It is the same payment |
| The block falls out of the chain | You owe it again, until the payment is in another block |
| It is taken back, or its coins go somewhere else | You owe it, and can settle again |
| The other one writes something meanwhile | It counts too. Afterwards that much is left |
| The other one takes a line back meanwhile | You paid too much, and now they owe you that |
| Both settle at once, because lines crossed | Both payments count. What is left is right |
| You pay another amount than the sum | That amount counts |

*Settled* on the page of the payment still means three blocks. The tab takes the first one, as the balance does.


## 4. What each side signs

**Nothing that could be shown to others. We want it that way.**

That a line came from your friend, your phone knows from the conversation. Each block there is sealed with a key that only the two of you have. So you know that it wasn't you, and then it was them. For anybody else that proves nothing, since you could have made the block yourself.

The reasons are these.

- A signed list of debts would be evidence for whoever gets hold of it. That can be a thief, somebody's former partner, or anybody who demands to see the phone.
- It would also prove who you ate with and when.
- The key that would sign is on the phone. A phone that was broken into signs anything, so the proof would be worth less than it looks.
- It wouldn't bring back any money. With a friend and at most 50,000 satoshis you talk, and don't sue.

Somebody who needs a promise that they can show to others can use *Prove it* in Messages, with a signing device and an exact text. That stays separate.

It isn't a secret kept by force either. Your friend can show the screen to anybody. It just isn't proof. And the payment itself is on the chain, where everybody can see it, without names.

**A mark for yourself.** Each line has a mark of eight bytes that only you can make and check. It is an HMAC over the other person, the number of the tab, the place in the row, a hash of your row before it, and the line. When your friend gives your row back, your new phone knows by the marks that you wrote these
lines, in this order. The key for it comes from the key of the payments account of the phone that wrote the line. A phone that was set up with the words has the keys of all earlier phones, so it doesn't matter how many you have lost. For *the other person* the program around the wallet gives 32 bytes that stay the same on all your phones and that nobody else can claim. Without them there is no tab, because then Ben could give your lines to Cleo, and she could show them as hers.

To an outsider the mark is a random number, unless you give away the key for it. That key is only used for marks, and no key for money can be worked out from it.


## 5. Attacks

A is you, and B is the other one, with a program that lies.

| What B tries | What happens |
|---|---|
| Writes that you owe 40,000 for nothing | It counts until you say no. No money moves without your finger, and settling shows you the lines that are new. **If you don't look, you pay it** |
| Hides it among many small ones | The same page adds up what B wrote since you last looked |
| Says no to a true line | It works. You lose at most what B owes you, and you see it |
| Says no to old lines that were settled long ago | If B settled, B is bound and nothing changes. **If you did, it works,** and the page then says that you owe B or B owes you, with the reason. You don't have to do anything about it |
| Writes a false line, settles the small rest and says that you agreed | "Gone through" binds only B. You can still say no |
| Settles, gets the pizza, and takes the payment back | Until it is in a block, B still owes it |
| Settles with a fee so low that it never gets into a block | B still owes it, and the page says *being settled* for as long as that takes |
| Says that a payment for something else was for the tab | The first answer counts |
| Says that your settlement never came | Your phone sees it in the chain and counts it. What B's phone shows is B's business |
| Doesn't give back all your lines after you lost the phone | The marks show if a line was changed or left out in the middle. **Lines missing at the end look just like fewer lines.** See section 6 |
| Gives back lines that you never wrote | They have no right mark and aren't taken |
| Changes B's own row after you lost the phone | The marks don't help here, as they are B's. See section 6 |
| Says after your loss that your settlement was for something else | What it was for has a mark of yours too. If it is missing, the page says that B can't show what this payment was for, and shows it next to the sum |
| Claims, after *you* lost the phone, a payment that somebody else made to you | It needs the mark of the address, which only the one who got it has (docs/PAY.md section 4) |
| Says, after *you* lost the phone, that B's own payment for something else was for the tab | **It works,** since only B's phone still knows what was said. It is at most that payment, and the sum then isn't the one in your list at the server |
| Fills your phone with lines | A row has at most 20,000 lines, a note 120 bytes, and a line at most 100,000,000 satoshis. When a row is full, a new tab begins |
| Sends other rows each time, so that your phone sends its own again and again | At most 60 times in about ten minutes, and then it waits |
| Begins a hundred tabs | A new one has to follow the last one that you agreed to |
| Writes something in the note that looks like part of the app | Notes are drawn as notes, and odd characters are taken out as they are now |
| Writes "Tuesday" on Friday | The phone keeps both times, and the page can show them |

**Your stolen phone.** Until you have a new one, the thief can write lines as you, and take back the ones you wrote. They can't settle without your finger. If the messenger drops the old phone once the new one has said hello, your friends' phones take nothing more from it. What the thief wrote stays there
with its time, and you go through it.

**The server** can hold back lines. Then the two phones show different sums for a while, and the page says which lines the other one hasn't seen. It can't change or invent any.

**A program that is older.** If a row has something that it doesn't know, it shows no sum and says that it needs an update. A wrong sum would be worse.


## 6. The list at the server

The app is meant to leave a sealed list of your people at the server. For each tab the program gives it 40 bytes: the number of the tab, how long both rows are, eight bytes of the hash of each, the sum, and the block at that time.

When a friend gives the rows back, the program compares them with the list. If something is missing or different it says for which of the two rows.

What is still possible is a loss of what was written since the last list. If the server also hides the newest lists and works together with your friend, it is more. The list itself isn't built.


## 7. What goes through the conversation

| Record | What is in it |
|---|---|
| Lines | the number of the tab, whose row it is, from which entry on, the hash of what is before it, and the entries with their marks. Up to 30 KB |
| Have | how long both rows are on this phone, with their hashes |

New entries go out by themselves. A phone that got some answers with *Have*, and so the other one knows that they arrived. If the hashes don't agree, the one who has more sends it. If your own row is different on the other phone, what is there comes first, and what only you have goes to the end of it. An entry that is there already is never replaced.

An entry has only one form in bytes. One that could be written differently is refused, since the hashes would differ. The other person's marks can't be checked, and are kept for giving them back.


## 8. How it was tested

- *Cases:* those of sections 2 and 3, with two phones, a chain, and stops in between. A settlement that falls out of the chain, one with a higher fee, one that is taken back, two at once, a lost phone on either side and a second one after it, an old copy that nobody noticed, both phones lost, and a row with 20,000 lines.
- *Section 5:* a contact who writes the records by hand tries most of its rows.
- *Bitcoin Core on regtest:* ten lines, one payment for all of them, and a new phone after that.
- *Storms:* the storms of docs/PAY.md section 12, where the three people also keep tabs. They write lines, say no, change limits, settle and begin new tabs, while programs stop, records come late or twice, blocks are replaced, old copies are put back and phones are lost. At the end both phones have to have the same rows and the same sum, each payment counts once,
  no line that a phone still had is gone or there twice, nobody is accused of giving back wrong lines, and what comes back after a loss fits the list. In 500 storms there were 18,376 lines, 5,227 words about lines and 1,642 settlements.
- *Storms with the rows alone:* two people and no payments, so that old copies can also be put back without anybody noticing. In 2,000 of them there were 94,800 lines, and 6,156 times a phone was lost or an old copy came back.
- *A model* of the rules without keys came first. The program follows the same rules, and the storms work out the sum in another way than the program does.

What isn't tested is anything on a phone, and how it looks.


## 9. Not in the first version

- Tabs for three or more. Splitting a bill writes one line on each of several tabs.
- Settling with several people in one transaction. It is cheaper, but each of them sees the other amounts.
- Interest, reminders that go out by themselves, or settling by itself.
- Money that lies under a tab as security. That would be a payment channel.
