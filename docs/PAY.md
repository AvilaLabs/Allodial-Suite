# Allodial Pay

This is the design of payments between two contacts, made on the Bitcoin chain. It is a piece of its own, in the folder `pay`. Messages
is meant to use it, and another app could. Section 12 says what is built and how it was tested. Nobody outside the project has reviewed it.

**It only works with test coins.** The program knows one network, regtest, which is a chain that somebody makes on their own computer and
where coins are worth nothing. It has no way to read an address, a block or a message of the real network, and tests check that it refuses them.


## 1. What it is for

You owe somebody in a conversation 20,000 satoshis. You tap the ₿ button, type the amount, tap *Pay*, and put your finger on the sensor. The other
phone shows the money at once, and says how certain it is.

It holds spending money and no savings. You set how much the wallet should hold at most, and it tells you when it holds more. Whoever has the unlocked phone,
or has broken into it, can spend what is in there.

Three things decide how it is built.

- Nobody is told which coins are yours, neither the host of the messages nor anybody on Bitcoin's network, as far as that is possible. Section 7
  says how far.
- What a contact, a peer or a host says about money isn't believed. The phone checks it.
- A payment on the chain isn't final when it arrives. The screens say so and don't hide it.


## 2. A payment from beginning to end

1. **Addresses ahead of time.** When both have payments switched on, each phone gives the other four fresh addresses through the conversation. So you can pay
   somebody whose phone is off. When one has been used, the phone that gave it sends another.
2. **You pay.** Your phone takes the oldest address that it hasn't used, picks the coins, and shows the amount and the fee. After your fingerprint it signs, and writes the
   signed transaction down before anything goes out.
3. **It goes two ways.** The whole transaction goes to the other phone through the conversation, and your phone gives it to Bitcoin's network. The other
   phone gives it to the network too. So it is enough if one of them is online.
4. **"On its way."** The other phone checks the transaction (section 5) and shows the amount. It isn't in the balance yet, and a line says that the
   sender could still take it back.
5. **"In a block."** Your phone sees the transaction in a block, and sends the proof through the conversation. The other phone checks the proof against the headers it
   has itself. If your phone is off, the other one finds the block without you.
6. **"Settled."** Three blocks deep. From the first block on the money is in the balance and can be spent.

If the chain drops that block, the payment goes back to *On its way*, and the balance goes down again. All of this is worked out anew each time from the
transactions and the chain, and there is no "paid" flag that could be left over.

**Asking.** A request has an amount and a note. The other person pays it with one tap and the fingerprint, or declines. You can take a request back as long as it
isn't paid. A request can be paid once. If a payment for it is under way, you can only raise its fee, or take it back once it is stuck.

**What a payment is for** is said when it is made, and goes along with it. That is nothing, one request, or the tab. The phone that gets it keeps the first answer. The payer's phone puts a mark on it that only it can make. So if you lose your phone, a contact can't tell the new one that your
payment was for something else.

**A tab.** Two people can keep a list of small things together and settle it now and then with one payment. No line on it moves money. `pay/TAB.md` has the rules.

**Somebody who hasn't switched payments on** sees that you want to send them something. Nothing is signed, and you can cancel it. When their addresses arrive your phone asks you again,
because the fee may be another by then.

**When it is stuck.** A payment that isn't in a block after six blocks is shown as stuck, on both phones. Either side can then raise the fee.

- *The sender* signs the payment again with the same coins and a higher fee (BIP125). The address and the amount stay the same. If the change was spent already in
  a later payment, replacing the first one would destroy the later one. So the later one is replaced instead, with a fee that is enough for both.
- *The receiver* spends the incoming coin to an address of their own with a fee that is enough for both. A miner who wants that fee has to take the payment too.

**Taking it back.** Until it is in a block, a sender can pay the same coins to themselves with a higher fee. The app offers that only for a payment that is stuck. Another wallet can do it at any moment, so we don't pretend that it is impossible.
Our program tells the other phone when it does that. Another program won't, and then the receiver's phone finds out from the chain: it looks for the coins of each payment that isn't settled, and when
a block has spent them in some other way it says *Taken back*.


## 3. The keys

    m / 86' / 1' / account' / 0 / i     addresses to receive (BIP86)
    m / 86' / 1' / account' / 1 / i     addresses for change

`account` is 806589 plus the generation of the phone. 80 65 89 is "PAY" in ASCII. Savings under the same words are at account 0, 1, 2 and so on, and the
keys for messages are in another part of the tree (MESSAGES.md section 2). All of them are separated by hardened steps, so the key of this account says nothing about any other.
1' is the number for test coins.

The phone keeps the private key of its own account, and of the accounts of your earlier phones if there were any, sealed with a key from Android's key store. It doesn't keep the words.

**A new phone gets a new account.** This is why the generation is in the number. If the old phone was stolen, the thief has the key of its account. They can't work out the next one from it. It also means that two phones never give out
the same address, even if the first one gave out some that nobody has paid yet. The new phone keeps looking after all the old accounts, since somebody may still pay to an address of them.

Moving the money to the new account costs a fee, so it depends on what happened to the old phone.

- *It was stolen.* Everything moves at once, with a fee that gets it into the next blocks. That is a race with the thief, so the limit of section 9 is what protects you.
- *It broke, or you have it in your hand.* Old coins are the first to be spent with the next payments. What is left moves by itself when the fee is at 3 satoshis for each virtual byte or below.

What the words don't bring back is who paid what, the notes and the requests. Those are only on the phones, like the messages.


### Getting the money with another wallet

The twelve words are enough, without this app. You need a wallet that takes BIP39 words, makes taproot addresses, and lets you type the path yourself.

| | |
|---|---|
| Kind of address | taproot, one key (BIP86) |
| Path of the account on the first phone | `m/86'/1'/806589'` |
| Second phone, third phone | `m/86'/1'/806590'`, `m/86'/1'/806591'` |
| Passphrase | none |
| How many addresses to look for | 500 for receiving and 100 for change |
| How many accounts to look through | the first ten, and ten more after the last one where you find something |

With Bitcoin Core you use two descriptors for each account, where `KEY` is the private key of the words (`xprv` or `tprv`). `importdescriptors` takes them with a range of `[0,499]` and `[0,99]`.

    tr(KEY/86'/1'/806589'/0/*)
    tr(KEY/86'/1'/806589'/1/*)

The numbers follow from a rule that the app keeps. It never gives out an address that is more than 499 after the last one that was paid and settled, and it never uses a change address more than 99 after the last one. A phone that went through ten generations without a single payment in any of them would break the last row, and then you look
through more of them.

This is for test coins. For real ones `1'` would be `0'`.


## 4. What goes through the conversation

Every record is short and goes like any other message, so the host can't tell a payment from a text.

| Record | What is in it |
|---|---|
| Addresses | up to twelve output keys of 32 bytes, each with a mark of 8 bytes |
| Request | an id, an amount in satoshis, a note |
| Withdraw, Decline | the id of a request |
| Wish | "I'd like to send you this much", to somebody who has given no addresses |
| Payment | an id, what it is for with the payer's mark, a note, the mark that came with the address, the signed transaction, and the amount and script of each coin it spends |
| Proof | a transaction, where it is in a block, and what is needed to check that |
| Refusal | the id of a payment and what was wrong with it |
| Taken back | the id of a payment, and the transaction that took its place |
| What do you know, and I know | for a phone whose notes are from before (section 8) |
| Lines, Have | the rows of a tab, and how long they are (`pay/TAB.md` section 7) |

A record that comes twice changes nothing the second time. A record with an id that is already taken by another one is dropped.

**Addresses belong to a conversation.** The phone writes down whom it gave each address to. If Ana's payment goes to an address that Ben was given, it isn't shown as Ana's. If somebody gives
you an address that is your own, or one that another contact gave you first, it is dropped. An address is used for one payment. It stays marked as used even if the
payment is taken back.

**The mark** is for the time after a phone was lost. The new phone knows its old addresses from the words, but not whom each was given to, and everybody can see in the chain that one of them was paid. So the phone that gives out an address adds eight bytes that are made from the
address with a key of the account. The payer sends them back with the payment. Only phones with the same words can make them, and they are never on the chain. So whoever shows the right ones was given this address, or has it from somebody who was. It isn't written down which contact that is, since the
new phone may know its contacts under other numbers.


## 5. What the receiver checks

- The bytes are one transaction and nothing after it, at most 20 KB, version 2, with all the usual limits on amounts.
- Exactly one output pays an address that this phone gave to this contact, or that an earlier one gave out, and the amount is the one that is claimed. The mark of the address is right.
- Every coin it spends is a taproot coin spent with one signature, and each signature is right for the amounts and scripts that were claimed for the coins.
- It is final. It has no lock of any kind. A lock to a block that has passed would do no harm, but a phone that was off for two days can't know whether it has.
- The fee is at least what the network passes on.
- If it replaces an earlier version of the payment, it spends at least one of the same coins. So at most one of them can ever count.

A signature covers the amount of each coin (BIP341). So a sender who lies about their coins makes a transaction that no block can hold. But the check doesn't show that the coins exist. That is why the
sender adds a proof for each coin, with the block it came in. The phone says which of these it is.

- *Checked:* every coin has been in a block that this phone knows.
- *Not checked:* at least one hasn't. The line under the amount then says that we can't see yet whether this money exists.

Neither of them shows that the coins are still there. They could have been spent an hour ago, and only a block with the payment in it settles that. So the amount isn't in the balance in either case.

**The proof** has the transaction, the hash of the block, the hashes that lead from the transaction to the block, and the first transaction of the block with its own. The first one is there because of a known weakness: somebody can make a transaction of exactly 64 bytes that also
reads as two hashes, and hang an invented transaction under it. The first transaction shows how deep the tree is, and then that no longer works. A transaction whose size is 64 bytes is refused as well.


## 6. Who can cheat whom

| Who | What they try | What happens |
|---|---|---|
| Sender | says they paid and sends nothing | nothing is shown |
| Sender | sends a transaction with coins that don't exist | *On its way, not checked*, never in the balance. After six blocks it is shown as stuck |
| Sender | pays, gets the goods, then takes it back | **works** until it is in a block. The screen says so all that time. For something you hand over at once, wait for the block |
| Sender | proves a payment with a block they made up | the header has to be in the chain with the most work that this phone knows |
| Sender | shows a payment to Ben as theirs | the address was given to Ben, so it is refused |
| Contact | says that a payment in the chain was theirs, after you lost your phone | they don't have the mark of that address, so it is refused. If you got the money from somebody who doesn't say so, it is in the balance without a name |
| Sender | sends the same payment twice as two | the second has the same coins and the same address, so it is refused |
| Receiver | says, after you lost your phone, that your payment was for something else | your mark on it doesn't fit, and the program says that it isn't clear what it was for |
| Sender | pays 330 satoshis and says that it is for your request of 20,000 | the request stays open |
| Receiver | says that nothing came | the sender has the transaction and the proof. A block doesn't lie |
| Receiver | gives an address that isn't theirs | the money goes there, and they have none. They can only cheat themselves. If it is one that somebody else gave you, or your own, it is dropped |
| Receiver | asks again for what was paid | it is a new request with its own id. The page of the contact lists what you paid, and the person has to notice |
| Receiver | sends thousands of requests or records | 20 open requests and 40 unfinished payments for each contact. What comes above that is dropped. While your new phone waits for their answer there can be 200 more, and each of them needs an address that you gave out once, with its mark |
| Receiver | asks for new addresses for ever | nobody can ask. New ones come when one was paid in a block, and at most 12 unpaid ones are out for each contact |
| Contact's hacked phone | gives the thief's addresses | **works.** The conversation is as safe as the phone at its other end. *Prove it* and a look at the amount help with large sums |
| Your hacked phone | pays the thief | **works,** up to what is in the wallet |
| Host of the messages | holds records back | the payment still gets into a block, and the receiver finds it in the chain. New payments wait when the addresses run out |
| Peer in Bitcoin's network | hides blocks | the phone has fewer headers than there are. It asks several peers, takes the chain with the most work, and says when it hasn't heard of a new block for two hours |
| Peer | sends a filter that leaves your payment out | the filters of several peers are compared. If they differ, the phone gets the block and finds out who was wrong. If all peers it talks to lie together, a payment is seen late, and never invented |
| Peer | says that a payment is in a block | the block has to have the work and the transaction |

What is never possible for any of them is to make the phone show money as received that isn't in a block with work behind it, or to make it pay without your confirmation.


## 7. Who learns what

**Your contact** learns the transaction. So they see the coins you paid with, how much change came back, and can follow both on the chain. If a coin came from Ana and you pay Ben with it, Ana sees that it moved, and Ben sees where it came from, though
neither sees a name. The program tries not to join coins of different contacts (section 10). This is a property of the chain, and the only cure is to pay in another way (section 11).

**The host of the messages** learns nothing new. The records look like all others, and it isn't asked about money.

**Bitcoin's network.** These are the ways to find out what happened to your coins.

| Way | What it costs | Who learns which coins are yours |
|---|---|---|
| Ask a server for your addresses, as many phone wallets do | almost nothing | the server, all of them, and your internet address |
| Bloom filters (BIP37) | little | every peer, nearly. Bitcoin Core has switched them off by default for this reason |
| Compact block filters (BIP157, BIP158) | about 20 KB for each block, so about 3 MB a day | nobody from the filters. A peer sees which few blocks you fetch in full |
| Every block | about 250 MB a day | nobody |
| Your own node | nothing more | nobody but you |

We take filters, from Bitcoin's own network or from your own node. Your own node is spoken to in the same way as any other, so there is one program for both, and the phone needs no password for it. The sizes are estimates for the real chain and weren't measured.

Day to day even the filters are hardly needed. A payer's proof settles a payment with only the headers, which are 80 bytes for each block. The phone gets filters when a payment is under way and no proof
came, when it hasn't looked for a day, and when a wallet is brought back from its words.

*A block that is fetched in full* says a little: there may be something of yours among its two or three thousand transactions. The phone also gets the newest blocks for the fee (section 10), and those look the same.

**Who hears a transaction first** can guess that it came from the one who told them.

| Way | What is wrong with it |
|---|---|
| Tell the peers you are always connected to | they connect the payment with your internet address and with the next one |
| Tell the host of the messages, or put it into the common lane | the host sees who wrote that block, and then knows that you paid |
| A connection only for this one transaction, to one peer taken at random | that peer still sees your internet address |
| The same through Tor | the best there is. Bitcoin Core does this with `-privatebroadcast`. The suite has no Tor yet |

We take the third now, and it should become the fourth before real money is used. Both phones send it, each after a random wait, so a peer that gets it can't tell whether it hears from the sender or the receiver.

A phone that speaks with Bitcoin's network can be recognized as such by whoever watches its line.


## 8. Stops, old copies and second phones

**A stop in the middle.** The program works out what changes, writes it down in one step, and only then lets anything out. A payment that was signed and not written down has never left the phone. A payment that was
written down and not sent is sent at the next start. Sending twice does no harm, since it is the same transaction.

**Two payments for one request.** This can't happen on one phone, since the request and the payment are written down together. If a payment is really gone, because a block spent its coins in another way and three more blocks came,
the request can be paid again. Before that, a new try would use other coins, and then both could end up in a block.

**An old copy of the notes** is the dangerous case. The phone then doesn't know what it paid since. If you pay the same request again with other coins, it is paid twice. Messages notices an old copy (MESSAGES.md section 5) and tells the wallet, and
from then on the wallet pays nothing until two things have happened.

1. It has read the filters from where the notes end up to the newest block. So it knows every coin that it spent in a block.
2. Every contact it can pay has said which payments it knows of from this phone, with the transactions that aren't in a block yet. If somebody doesn't answer, it goes on without them after 144 blocks, about a day. By then what was paid is in a block or
   stuck. What they had asked for stays closed until they do answer, and the phone asks them again every 36 blocks.

The wallet can also notice by itself. If it finds a payment in the chain that was made with its key and that it doesn't know, it does the same.

If an old copy is put back and nobody notices, there is still a way to pay twice: the request is paid again within the minutes before the first payment is in a block. The receiver's phone sees two payments for one request then, and says so.

**A new phone** brought back from the words is in the same place, and does the same. It asks its contacts when it has looked through the chain, since before that it couldn't tell whether a payment they speak of is its own. They tell it what it paid them, and also what they paid it, up to the
newest 200 of each kind. So the money that was found in the chain gets its names and notes back. If a fee was raised just before the phone was lost, the contact may only know the version from before. The wallet finds the other one in the chain, and sees that it is the same payment. If both phones of a conversation are lost, nobody knows them any more, and the money is there without a name. A payment that the old phone signed can still get into a block later. So the new one reads the filter of every block for a day, and for as long as there is money left
in the old account.

**Two phones with the same words** have different accounts when they come one after the other. If somebody forces two to run on one account, they can spend the same coin twice, and only one of the two payments counts. The other is shown as taken back. No money is lost by it, and both phones say that
another one is using the account.

**A wrong clock** changes nothing about money. Everything that matters is counted in blocks. The clock is only used to refuse headers from more than two hours ahead, as Bitcoin does, and to say that no block came for a long time. If the
phone's clock is behind by more than that, new blocks are held back until it is right, and the screen says that the clock could be the reason.

**A chain that reorganizes.** The phone remembers in which block it saw a transaction, by the hash of the block. That counts only while the block is in the best chain. If the chain goes back to the old block, it counts again.


## 9. How much is in there

You set a limit when you switch payments on. We suggest 200,000 satoshis. If more comes in, a line on the wallet's page says so and offers to send the rest to an address of your savings. Nothing is refused because of it, since a coin that somebody
paid can't be sent back for free.

Every payment needs the fingerprint or the code of the phone. Amounts above a quarter of the limit are shown once more on a page of their own.


## 10. Coins, change and fees

Amounts are bitcoin and nothing else, shown as satoshis or as ₿. Inside they are whole satoshis everywhere, in 64 bits, and adding two of them is checked. There is no floating point.

**How large.** A payment with one coin and change takes 154 units of size (virtual bytes), and each further coin 57.5.

| Fee rate (sat/vB) | A payment | Spending one more coin |
|---|---|---|
| 1 | 154 | 58 |
| 10 | 1,540 | 575 |
| 300 | 46,200 | 17,250 |

We expect 300 to be normal one day. So a coin below about 17,000 satoshis may one day cost more to spend than it is worth, and paying 5,000 on the chain makes no sense then. The program takes that into account in these places.

- **Choosing coins.** Among the ways to pay, it prefers in this order: one that joins no coins that different contacts know of, one that leaves no change below 17,250, and then the one that costs least. A coin counts as known by the contact who paid it, and by everybody who saw a payment that it is the change of.
- **Tidying up.** When the fee is at 3 or below, a payment also takes in small coins that the same people know of, up to four. That costs little now, and saves much later.
- **Change** goes to a fresh address, at a random place among the outputs. If the change would cost more to spend at today's rate than it is worth, there is none, and it goes to the fee. The screen shows the whole fee.
- **Before you pay,** the fee is shown next to the amount. Above a twentieth of the amount it is marked, and above a quarter you have to confirm it on its own.
- **Requests for little** say that the coin could be worth less than it costs to spend.

**What the rate should be.** Asking a server for it would be simple, but then it can make everybody pay too much. The phone takes the newest three blocks. What the miner got above the new coins, divided by the size of the block, is the average rate that people paid. The middle one of the three is suggested, never less than 1 and never
more than 1,000. The person can choose another. If it was too low, it can be raised.

**What it won't do.** The fee is never more than the person confirmed. The program signs exactly what was shown on the screen, and if something has changed since, it signs nothing and shows it again. Before a transaction is written down it goes through the same checks as one from somebody else.


## 11. Other ways to move the money

The screens and the records above don't know how the money moves. They work with a small interface: give out something that can be paid, say what a payment would cost, make it, check one that came, and say how far it is. The chain is the first one behind it.

| | The chain, as here | Lightning |
|---|---|---|
| The other phone is off | works | needs somebody who holds it for them, or both online |
| Final | after a block, about ten minutes | in seconds |
| Fee for 5,000 satoshis at 300 sat/vB | 46,200 | usually under 1 percent, once there is a channel. Opening one costs a transaction on the chain |
| What you need before the first payment | nothing | a channel with room in it, and room on the other side to receive |
| Who sees it | everybody sees amounts, nobody names | the ones in between see parts of it |
| What must not go wrong | losing the words | also losing the state of the channel, and being offline for too long |

For something that should feel like handing over cash, Lightning is the better way once it is set up, and small amounts won't work on the chain when fees are high. The chain is the first step because it needs nobody else, and because the other needs it underneath.


## 12. What is built

| Folder | What is in it |
|---|---|
| `pay/core` | the wallet and the payments: keys, transactions, headers, proofs, filters, coin choice, the records of section 4, the tab, and the messages of Bitcoin's network. It opens no file and no connection |
| `pay/run` | a folder for the notes that survives a stop at any moment, connections to nodes on this computer, and a program for the terminal |
| `pay/look` | drawings of the screens, light and dark, and the script that makes them |

No app uses it yet.

**Try it.** This starts Bitcoin Core with a chain of its own and shows a few days of two people who pay each other. It needs a folder with `bitcoind` and `bitcoin-cli`. With `-` at the end it takes commands from you.

    cargo run -p suite-pay-run --bin pay -- /path/to/bitcoin/bin

**How it was tested.**

- *Official examples:* the test vectors of BIP32, BIP86, BIP158, BIP340, BIP341 and BIP350.
- *Against Bitcoin Core 32.1* on regtest: it accepts the payments, a higher fee in place of a lower one, the coin that pulls a payment along, and the one that takes it back. It derives the same addresses from the words, and with the two descriptors of section 3 it finds the same money.
  Blocks were replaced by others, and a wallet was brought back from its words alone. A tab with ten lines was settled with one payment, and was the same on a new phone.
- *Section 6:* most of its rows, as somebody hostile would try them, and thousands of damaged records. Several peers that disagree were only tried without a network.
- *Storms:* three people pay, ask, decline, raise, take back and keep tabs in random order. Meanwhile programs stop between any two steps, records come late or twice, fees change, blocks are replaced, old copies of the notes are put back and phones are lost. Now and then somebody claims a payment of somebody else that is in the
  chain. At the end every balance has to be what is on the chain, no request may be paid twice, no address may be used twice, both sides have to say the same, and whoever was paid has to know by whom, also on a new phone. The last 500 storms had 5,055 payments, 16,307 stops, 778 lost phones, 515 old copies, 1,714 false claims and 2,685 times when blocks were replaced.
  Earlier runs found several errors, which are fixed. One of them showed up only once in 135 storms, so there may be others that are rarer.
- *A stop at each step of writing:* afterwards all changes are there or none.
- *The real network:* its addresses, its headers and its messages are refused.

    cargo test -p suite-pay -p suite-pay-run
    PAY_CORE=/path/to/bitcoin/bin cargo test -p suite-pay-run --test core -- --include-ignored --test-threads=1

**What isn't there, and what we know is weak.**

- Nobody outside the project has looked at it, and it hasn't run on a phone.
- There is no Tor. The peer that gets a payment first sees an internet address.
- Finding peers on the real network, and choosing honest ones among them, isn't written. It speaks only to nodes on this computer.
- The phone doesn't say yet that it hasn't heard of a new block for two hours, or that its clock could be wrong.
- The random wait before a payment is given to the network isn't written. The program around the wallet has to add it.
- The key of the account is in the memory of the program while it runs, and in its sealed notes. Whoever controls the phone can take it.
- The rule for the difficulty of the real network is written and was tried only with a few cases, since regtest never changes its own.
- The newest blocks are fetched in full to see what is paid now. On the real network that would be a few megabytes each hour, so it should only happen when somebody is about to pay.
- An old copy of the notes that nobody notices can still pay a request twice within the minutes before the first payment is in a block (section 8).


## 13. What Allodial Key would need

Nothing here needs it, and nothing is built that assumes it. Now the words are typed into the phone once, and the phone keeps the key of the account.

1. **The key of one account.** A request that gives out the private key at m/86'/coin'/806589'+generation' after the screen has said *Spending money for a phone, account number so and so*. It should refuse all other account numbers, since those can be savings. Without it the words have to be typed into the phone, and this is the
   largest risk of the whole design.
   The device already gives out an everyday branch for a wallet number (`authority_get_everyday`), and one for "PAY" would need no change to its firmware. Then the addresses would not be those of BIP86, and no other wallet could bring the money back from the words without knowing the path.
2. **Topping up from savings.** The device should show an address of this account as *your own spending money* and not as somebody else's. It can work that out by itself.
