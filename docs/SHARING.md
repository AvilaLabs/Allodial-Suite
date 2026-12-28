# Several people

How blocks are stored and fetched once documents are shared. This is for later. The first version is for one person with
several computers, and [STORAGE.md](STORAGE.md) says how that works. Where the two differ, the simpler one is what exists. Nothing
on this page is built.


## 1. The problem

The app sends a block of 1 KB every ten seconds while it runs, whether or not anyone is writing. Two things
don't work yet. The host can't tell a block with nothing in it from a real one, so it has to keep both. And giving
every block an unrelated address doesn't hide much, because the blocks arrive over one connection, and the host can
group them by that.


## 2. Lanes

A running app writes one lane, which is a row of blocks, one every ten seconds. Every edit goes into it, whichever
document it belongs to. When there is no edit the block is filler. The host sees a lane and never sees a document.

Each block is sealed twice. The outer layer opens for everyone who reads the lane, and holds the block's number and the hash of
the one before, so a reader notices when the host has dropped or changed one. The inner layer opens only for
the people in that document. Anyone else can't tell it from filler.

The lane gets a new name at midnight UTC, for everybody at once and over a new connection. The name is made from a public key L
that only the readers have, so they can work out tomorrow's name and the host can't.

    lane key of the day = L + TH("allodial-suite/v0/lane", L || day) * G

**Writing.** The host only takes a block from whoever has the secret of that day's key. The app shows this with a check made from a secret that it shares
with the host, not with a signature. A host that kept signatures could later prove who wrote what. The check names the host, the lane, the number and
the block. A reader has L and can find the lane, but can't write in it. The secret of one day together with L gives the secrets of the other
days under the same L, so none of them ever leaves the app that writes the lane.

A host that works with a reader could still slip a block into a lane. So being in a lane doesn't show who wrote something. The
check inside the document does.

**A new L every month.** The app passes the next one on inside the shared documents, and only changes to it once that is done. Until then it
goes on with the last one it announced, and readers keep looking there. Somebody who joins gets the current one, so they can't pick
out your lanes from before.

Each Allodial Key identity has lanes of its own. Two people who read the same lane can find out that they know the same person.


## 3. Fetching

On a small host everybody downloads every lane. It is what a Bitcoin node does with blocks. The host can't see from this who
reads whom, because everyone asks for the same thing. The app keeps what it can open and forgets the rest. It gets its own lane back too, and
sees whether everything it sent is there.

| Lanes running all day | Each app downloads | After two weeks away | The host sends |
|---|---|---|---|
| 10 | 88 MB a day | 1.2 GB | 27 GB a month |
| 50 | 442 MB a day | 6.2 GB | 0.7 TB a month |
| 200 | 1.8 GB a day | 25 GB | 10.6 TB a month |

On a phone plan, after a long time away, or on a host that has grown too big for this, the app can read only the lanes it needs, each over a Tor
circuit of its own. The host can then work out who reads whom from the circuits that start and stop together.

A second host run by somebody else would fix that for large hosts. The app asks one for the XOR of a random half of the lanes, and
the other for the same half with the wanted lane added or taken out. The two answers together give that lane (Chor and others, 1995; Talek, 2020,
does this for group messages). The work is small, 0.6 ms for one block out of 10,000 lanes on a laptop. The two hosts would have to agree on the
list of lanes and on every block first, or one bad block spoils half of the answers. That is for later.


## 4. Keeping and bringing back

**Lanes are kept for two years,** and then every block is deleted, whatever is in it. The host needs no hint
about which were filler.

**Backups.** The app makes one the first time it runs and then every month. It has a full copy of the documents, their keys, and the L of everybody
whose lanes the app reads. It is sealed under a key that only the owner has and padded up to a power of two. Its address is made from the owner's everyday
key, the computer's number and the month. The app reads it back later over another connection to see that it is there.

**Between backups** the app puts every new secret into its own lane at once, sealed for the owner. That is any key that can't be made again from the words, such as
the key of a new document or the L of a collaborator.

**Pictures and other large things** are sent once by themselves, and again after a year, by any member who still has the document. If one gets old and
can't be renewed, the app says so.

Backups and large things are kept for three years, so that all of it is still there for two years after the app last ran.

**Bringing everything back.** The words give every everyday key the owner has had. For each of them the app looks at computer numbers 1 to 64, for lanes
as well as backups, and doesn't stop at a gap. It takes the newest backup of each computer, adds what is in its lane since then, and merges them.
Then it needs what other people wrote in the meantime. It can fetch only their lanes, which is quick and shows the host who they are, or every lane
of that time, which is 13 GB for a month on a host with 50.

A new computer takes a number that has nothing under it. If it ever finds blocks there that it didn't write, it takes another.

| For each computer | Kept at the host | At $7 per TB per month |
|---|---|---|
| Lane, app runs 8 hours a day | 2.2 GB | 1.5 cents a month |
| Lane, app always runs | 6.5 GB | 4.5 cents a month |
| Backups of 50 MB of documents | 2.4 GB | 1.7 cents a month |

This is the storage alone. What the host sends is in section 3.

If the app hasn't run for two years and no computer has the files, they are gone.


## 5. Three speeds

| | Rate | Used for |
|---|---|---|
| Steady | 1 KB every 10 s | edits and notices |
| Live | 256 bytes, 20 times a second | two or more people in a document together |
| Bulk | as fast as it goes | pictures, large pastes, backups, bringing everything back |

Steady is enough for one person writing. A block holds more than anybody types in ten seconds.

A live session has a lane of its own with a random name, used once. The apps find out from the steady lanes that somebody else has the
document open, so a session begins about ten seconds after the second person arrives. The steady lanes go on as before.
In a session of ten, each person sends 18 MB an hour and receives 166 MB. Live blocks are passed on and not kept. The
edits in them go through the steady lane as well.


## 6. Joining, leaving and a stolen laptop

**Joining.** Nobody can prove to a newcomer who made the older changes, since the checks were made for the people who were there. The app says
that the older history comes from whoever invited them. If the newcomer already has another member's key from
somewhere else, that member's app can confirm the document to them.

**Leaving.** When somebody is removed, the document gets a new key, and each member's app changes to it when it hears of it. What a member
writes before that, offline for example, can still be read with the old key. Each app also drops any next L it had already passed on and makes another. The
removed person can see when a member's app runs until that app has changed its L, or for as long as they share another document.

**A stolen laptop.** The thief has every key that was on it. The owner replaces the everyday key with the seed, as Allodial Key does for any site. The others know the
owner's key, so they can check the replacement, and their apps then share a new secret with the new everyday key. Every document gets a new key and every
lane a new L, passed on under that secret. What the thief could already read stays readable to them.


## 7. What the host still learns

- How many apps are running, and when each one runs. Lanes that keep the same hours can be matched from day to day, and
  so can the lanes of one person's computers or identities.
- When there is a live session, how many people are in it, and how long it lasts. On a small host, seeing which apps run during each
  session shows after a few of them who works together.
- When something large is sent or fetched, its size rounded up to a power of two, and how many fetch it. A backup or a picture is one of these.
- When somebody brings everything back, and with the quick way, whose lanes they read.
- With somebody who doesn't use Tor, their IP address and which lane is theirs.
- With somebody who reads only the lanes they need, probably which ones.

A host with a past or present collaborator of yours can also connect your lanes to you for as long as that person has the L of.

A host can cut off the end of a lane, and to the others it looks as if the app were closed. The writer's own app notices, since it gets its lane back.

It doesn't learn who anybody is, how many documents there are, or when somebody outside a live session is typing.


## 8. What has to hold

- L and the document keys are passed on inside sealed documents or in person. After a stolen laptop they go by an exchange on
  secp256k1, so somebody who recorded it and breaks the curve later could read what comes after. Meeting in person once more ends that.
- The host has one published key for its tokens and proves with each one that it used it (as Cashu does with DLEQ). Otherwise it could mark the
  tokens of a customer.
- Losing work is the worst thing that can happen here, so the cases in sections 4 and 6 have to be run as tests, with laptops stolen, months
  missed and blocks dropped, before anybody keeps a real document in it.
