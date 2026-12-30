// The pages on which somebody gets their Allodial Key: what they say and in which order they come. Drive, Messages and the click-through in
// web/welcome-try all read this file, so a change here is a change everywhere. What is drawn is in web/keyart.js, and in KeyArt.java for Messages.
//
// `order` has the names of the pages. Each page has a drawing or none, a title, a `body` from top to bottom, and the button that goes on.
//   text    a paragraph              strong  one in bright letters         ask   a question over the choices
//   note    small letters            way     a choice, with `does`         why   a line with a small drawing beside it
//   link    a quiet way to `does`
// `only` limits a part to Drive, Messages, phone or computer, or to two of them with a space between. {app} is Drive or Messages, {here} is phone or
// computer, and {1} to {3} are numbers of words. `when` limits a part to "now" or "later", and `movable` says which of the two it is. It is the one
// switch for everything that offers to move to a key on a signing device. As long as it is off, the pages only say that this isn’t built.
// `asked` is for every place where somebody types their key, and for the settings. `kinds` is what the settings say about the key. It has to stay JSON from the first brace to the last, since Messages reads it like that.
'use strict';

const FIRST = {
  "order": ["account", "sites", "where", "words", "prove", "hot", "opens"],
  "movable": false,
  "asked": "Only enter it when you’re opening an Allodial app yourself. Anyone else who asks for it is trying to steal it.",

  "account": {
    "drawing": "login",
    "title": "An account you own",
    "body": [
      { "text": "Messages uses an Allodial Key instead of your phone number. No company issues it, and none can take it away.", "only": "Messages" },
      { "text": "When you sign in with an email, a company controls the account. It can reset, lock or close it.", "only": "Drive" },
      { "text": "An Allodial Key belongs to you. No company issues it, and none can take it away.", "only": "Drive" }
    ],
    "next": "Next"
  },

  "sites": {
    "drawing": "sites",
    "title": "One key for any website",
    "body": [
      { "text": "Any website can accept it instead of an email and password, without asking us. Each site sees a different key, so your accounts can’t be linked by it.", "only": "Drive" },
      { "text": "Today it works with the Allodial apps. Other websites have to add support for it, and none has yet.", "only": "Drive" },
      { "text": "You only do this once. The same key signs you in to every Allodial app, and any website can accept it instead of an email and password.", "only": "Messages" },
      { "text": "No website outside of our apps accepts it yet.", "only": "Messages" }
    ],
    "next": "Next"
  },

  "where": {
    "drawing": "sheet",
    "title": "Your key is 12 words",
    "body": [
      { "strong": "You write them on paper. No one can reset them." },
      { "text": "If you lose the paper and your devices, you lose everything the key opens. We can’t recover it for you." },
      { "ask": "Where do you want to create it?", "only": "Drive" },
      { "way": "On this {here}", "text": "Quick start. You’ll need a pen and paper", "does": "make", "only": "Drive" },
      { "way": "Create my key", "text": "You’ll need a pen and paper", "does": "make", "only": "Messages" },
      { "way": "On a signing device", "text": "A separate device that’s never online", "does": "signer", "only": "Drive" },
      { "note": "For long-term security, use a signing device.", "only": "Drive" }
    ]
  },

  "words": {
    "drawing": "words",
    "title": "These 12 words are your key",
    "body": [
      { "text": "The words don’t unlock your key. They are your key. Anyone who has them has your key, on any phone or computer." },
      { "text": "Write them on paper and put “Allodial Key” at the top. Don’t take a photo or save them in a file." },
      { "text": "Never share them. Anyone who asks for them is trying to steal your key." },
      { "note": "They were generated at random on this {here} just now." }
    ],
    "next": "I wrote it down"
  },

  "prove": {
    "title": "Check your key",
    "body": [
      { "text": "Enter word {1}, word {2} and word {3} from your paper. After this, the app can’t show you your key again." }
    ],
    "next": "Continue"
  },

  "hot": {
    "title": "This is a hot seed",
    "body": [
      { "text": "Your key was created on a {here} that goes online. That’s called a hot seed, and it’s fine to start with." },
      { "text": "For long-term security, use a key from a signing device. That’s a small device just for keys, and it stays offline." },
      { "when": "later", "text": "You’ll be able to move everything to a new key on a signing device. We’re still building that." },
      { "when": "now", "text": "You can move everything to a new key on a signing device at any time, in Settings." },
      { "strong": "Don’t enter these 12 words on a signing device. They’ve already been on a {here}, so you’d need a new key." },
      { "link": "What’s a signing device?", "does": "signer" }
    ],
    "next": "Continue"
  },

  "kinds": {
    "title": "Your key",
    "made": { "title": "Hot seed, made on this {here}", "hot": true },
    "typed": { "title": "Hot seed, typed on this {here}", "hot": true },
    "given": { "title": "Hot seed, the same one as in {other}", "hot": true },
    "used": { "title": "Hot seed, used on this {here}", "hot": true },
    "device": { "title": "From another device", "text": "This {here} got your key from another device and doesn’t know where it was created." },
    "app": { "title": "From the Allodial Key app", "text": "Your key is in the Allodial Key app. {app} never sees it." },
    "signer": { "title": "On a signing device", "text": "Your key was created there and has never been online." },
    "text": "A hot seed is a key that has been on a device that goes online. It’s fine to start with. For long-term security, use a new key created on a signing device.",
    "later": "We’re building a way to move to one.",
    "move": "Move to a signing device",
    "what": "What’s a signing device?"
  },

  "opens": {
    "drawing": "opened",
    "caption": "This picture is made from your key. You’ll see it in every Allodial app.",
    "title": "Your key now opens {app}",
    "body": [
      { "only": "Messages", "why": "number", "title": "No phone number and no email.", "text": "So no one can get in by taking over your number." },
      { "only": "Messages", "why": "sealed", "title": "Only the two of you can read it.", "text": "The server can’t." },
      { "only": "Messages", "why": "apart", "title": "No directory.", "text": "People can’t look you up. They can only message you once you’ve connected." },
      { "only": "Drive", "why": "reset", "title": "No email and no reset.", "text": "So no one can get your files by resetting your password." },
      { "only": "Drive", "why": "file", "title": "Your files are locked with your key.", "text": "The server that stores them can’t open them." },
      { "only": "Drive", "why": "paper", "title": "No one can take your key away.", "text": "If a server drops you, you still have your key and your copies." },
      { "text": "Your key exists only on your paper. Keep it safe. We’ll never ask you for it." },
      { "only": "Drive phone", "note": "Your files are only on this phone for now. Your key can’t restore them, so keep another copy." },
      { "link": "Try your key in a sample shop", "does": "shop" }
    ],
    "next": "Open {app}"
  },

  "shop": {
    "drawing": "shop",
    "title": "See how signing in to a website could work",
    "body": [
      { "text": "This shop is only an example. No real shop accepts your key yet." }
    ]
  },

  "shopped": {
    "drawing": "shopped",
    "title": "That’s everything",
    "body": [
      { "text": "You signed in without an email or password, so the shop has nothing of yours to leak." },
      { "note": "A real website would get its own key, and you’d have to approve it first." }
    ],
    "next": "Open {app}"
  }
};

/** A page as it is for one app on one kind of screen, with everything in braces filled in. */
FIRST.page = (name, app, here, numbers = []) => {
  const say = (s) => s.replace(/\{(app|here|[1-3])\}/g, (_, k) => (k === 'app' ? app : k === 'here' ? here : numbers[k - 1]));
  const p = FIRST[name], has = (b) => (!b.only || b.only.split(' ').every((k) => k === app || k === here)) && (!b.when || b.when === (FIRST.movable ? 'now' : 'later'));
  return { ...p, title: say(p.title), next: p.next && say(p.next), body: p.body.filter(has).map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, say(v)]))) };
};
/** What the settings say about a key: `title`, `text`, whether to say `later`, and `move` if there is a way. */
FIRST.kind = (kind, app, here) => {
  const all = FIRST.kinds, k = all[kind] || all.used, say = (s) => s.replaceAll('{here}', here).replaceAll('{app}', app).replaceAll('{other}', app === 'Drive' ? 'Messages' : 'Drive');
  return { title: say(k.title), text: say(k.text || all.text), later: k.hot && !FIRST.movable && all.later, move: k.hot && FIRST.movable && all.move };
};
if (typeof module !== 'undefined') module.exports = FIRST;
