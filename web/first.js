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
  "asked": "You only type it when you open an Allodial app yourself. No website, no shop and nobody who writes or calls ever needs it. Whoever asks you for it wants to take it.",

  "account": {
    "drawing": "login",
    "title": "An account you own",
    "body": [
      { "text": "When you sign in with an email, a company keeps the account. It can reset it, lock it or close it." },
      { "text": "An Allodial Key is yours. No company gives it to you, and none can take it away. You sign in with it, and nobody stands in between." }
    ],
    "next": "Next"
  },

  "sites": {
    "drawing": "sites",
    "title": "One key for any website",
    "body": [
      { "text": "Any website can accept it in place of an email and a password, and doesn’t have to ask us. Each one gets a different key from you, so the keys don’t tell them that you’re the same person." },
      { "text": "Today it opens the Allodial apps. Other websites have to add it first, and none has yet." }
    ],
    "next": "Next"
  },

  "where": {
    "drawing": "sheet",
    "title": "Your key is 12 words",
    "body": [
      { "strong": "You write them on paper, and nobody can reset them." },
      { "text": "If you lose the paper and your devices, what the key opens is lost too. We can’t bring it back either." },
      { "ask": "Where do you want to make it?" },
      { "way": "On this {here}", "text": "The simple way, with a pen and paper", "does": "make" },
      { "way": "On a signing device", "text": "Separate hardware that’s never on the internet", "does": "signer" },
      { "note": "What has to stay safe for many years is better off on a signing device." }
    ]
  },

  "words": {
    "drawing": "words",
    "title": "These 12 words are your key",
    "body": [
      { "text": "They don’t unlock it. They are it. Whoever has these words has your key, on any phone or computer, and it works even if we’re gone." },
      { "text": "Write them on paper and put “Allodial Key” at the top. Take no photo and make no file of them." },
      { "text": "No website, no shop and nobody who writes or calls ever needs them. Whoever asks you for them wants to take your key." },
      { "note": "They were picked at random on this {here} just now. There are about 340 trillion trillion trillion such keys, so nobody guesses yours." }
    ],
    "next": "My key is on paper"
  },

  "prove": {
    "title": "Type three words of your key",
    "body": [
      { "text": "Look at your paper and type word {1}, word {2} and word {3}. After that the app forgets your key, and nobody can show it to you again." }
    ],
    "next": "Continue"
  },

  "hot": {
    "title": "This is a hot seed",
    "body": [
      { "text": "That’s a key that was made on a phone or computer that goes online. Yours was made on this {here}. You can begin with it." },
      { "text": "What has to stay safe for many years needs a key that was never online. A signing device makes one. It’s a small piece of hardware only for keys, and it stays offline." },
      { "when": "later", "text": "We’re building a way to move everything over to a new key from a signing device. Until it’s there, go on with this one." },
      { "when": "now", "text": "You can make a new key there and move everything over to it at any time. You find that in the settings." },
      { "strong": "Don’t type these 12 words into a signing device. They’ve been on a {here}, so they stay a hot seed there too. It has to be a new key." },
      { "link": "What a signing device is", "does": "signer" }
    ],
    "next": "Continue"
  },

  "kinds": {
    "title": "Your key",
    "made": { "title": "Hot seed, made on this {here}", "hot": true },
    "typed": { "title": "Hot seed, typed on this {here}", "hot": true },
    "given": { "title": "Hot seed, the same one as in {other}", "hot": true },
    "used": { "title": "Hot seed, used on this {here}", "hot": true },
    "device": { "title": "From another device", "text": "This {here} got your key from another phone or computer, and doesn’t know where it was made." },
    "app": { "title": "From the Allodial Key app", "text": "The app has your key and {app} never sees it. The app shows if it’s on a signing device." },
    "signer": { "title": "On a signing device", "text": "Your key was made there and was never online." },
    "text": "A hot seed is a key that was on a phone or computer that goes online. That’s fine to begin with. What has to stay safe for many years needs a new key that’s made on a signing device.",
    "later": "We’re building a way to move to one.",
    "move": "Move to a signing device",
    "what": "What a signing device is"
  },

  "opens": {
    "drawing": "opened",
    "caption": "This drawing comes from your key. Every Allodial app shows it.",
    "title": "Your key now opens {app}",
    "body": [
      { "only": "Messages", "why": "number", "title": "No phone number and no email.", "text": "So nobody gets in by taking over your number." },
      { "only": "Messages", "why": "sealed", "title": "Only the two of you can read it.", "text": "The server can’t." },
      { "only": "Messages", "why": "apart", "title": "Everybody gets a different key from you.", "text": "There’s no list where somebody could look you up." },
      { "only": "Drive", "why": "reset", "title": "No email and no reset.", "text": "So nobody gets your files by resetting your password." },
      { "only": "Drive", "why": "file", "title": "Your files are locked with your key.", "text": "Whoever stores them can’t open them." },
      { "only": "Drive", "why": "paper", "title": "Nobody can take the key from you.", "text": "If a server drops you, you still have it and your own copies." },
      { "text": "Your key is only on your paper now, not with us. Keep it safe. We never ask you for it." },
      { "only": "Drive phone", "note": "For now your files are only on this phone. Your key doesn’t bring them back, so keep another copy of them." },
      { "link": "Try your key in a made-up shop", "does": "shop" }
    ],
    "next": "Open {app}"
  },

  "shop": {
    "drawing": "shop",
    "title": "This is how a website could do it",
    "body": [
      { "text": "This shop is only an example, and no real one takes your key yet. Press the button." }
    ]
  },

  "shopped": {
    "drawing": "shopped",
    "title": "That was all",
    "body": [
      { "text": "You got in without an account at a company. The shop has no name, no email and no password of yours that it could lose." },
      { "note": "A real website would get a different key from you, and you’d be asked before it gets one." }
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
