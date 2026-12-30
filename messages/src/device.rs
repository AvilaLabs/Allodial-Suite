//! What the program asks a signing device for, and a device made of software that answers the same way.
//!
//! The requests are four of those in Allodial Key's DESIGN.md section 7, and nothing in the firmware has to change for
//! them. The program never sees the seed. Somebody has to approve each request on the device, so an answer can
//! take long or never come.

use crate::kin::{owner_hash, Owners};
use crate::rows::{self, Both};
use crate::seal::{signed, Random};
use crate::tree::{is_context, is_text, text_hash, Branch, Owner, Watch, CHAT, GENERATIONS, SEAL};
use suite_core::keys::WALLETS;
use suite_core::wire::{Reader, Writer};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Request {
    /// `authority_get_watchonly`
    Watch { wallet: u32 },
    /// `authority_get_everyday`
    Everyday { wallet: u32, generation: u32 },
    /// `authority_sign`
    Sign { context: String, text: String },
    /// `authority_replace_many`, for all of these names at once
    Replace { names: Vec<String>, generation: u32 },
}

#[derive(Clone, PartialEq, Eq)]
pub enum Answer {
    Watch(Watch),
    Everyday(Branch),
    /// The signature that rests on the curve. The device makes a second one from hashes, which isn't used here.
    Signature([u8; 64]),
    /// A row for each name, in the same order.
    Replaced(Vec<Both>),
}

impl Request {
    /// What is on the device's screen, line by line. The phone can show it too, so that you can compare.
    pub fn screen(&self) -> Vec<String> {
        match self {
            Request::Watch { wallet } => vec![format!("Share the watch-only key of identity #{wallet}?")],
            Request::Everyday { wallet, generation } => vec![
                format!("Give this computer the everyday key of identity #{wallet}, generation #{generation}?"),
                "It can sign as you until the key is replaced.".into(),
            ],
            Request::Sign { context, text } => vec![context.clone(), text.clone()],
            Request::Replace { names, generation } => {
                let who = if names.len() == 1 { "1 person".into() } else { format!("{} people", names.len()) };
                vec![format!("Replace the everyday key for {who}. Generation #{generation}")]
            }
        }
    }

    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        match self {
            Request::Watch { wallet } => {
                w.byte(0);
                w.num((*wallet).into());
            }
            Request::Everyday { wallet, generation } => {
                w.byte(1);
                w.num((*wallet).into());
                w.num((*generation).into());
            }
            Request::Sign { context, text } => {
                w.byte(2);
                w.bytes(context.as_bytes());
                w.bytes(text.as_bytes());
            }
            Request::Replace { names, generation } => {
                w.byte(3);
                w.num((*generation).into());
                names.iter().for_each(|n| w.bytes(n.as_bytes()));
            }
        }
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Request> {
        let mut r = Reader(b);
        let text = |b: &[u8]| String::from_utf8(b.to_vec()).ok();
        let q = match r.byte()? {
            0 => Request::Watch { wallet: r.num()?.try_into().ok()? },
            1 => Request::Everyday { wallet: r.num()?.try_into().ok()?, generation: r.num()?.try_into().ok()? },
            2 => Request::Sign { context: text(r.bytes()?)?, text: text(r.bytes()?)? },
            3 => {
                let (generation, mut names) = (r.num()?.try_into().ok()?, vec![]);
                while !r.is_empty() {
                    names.push(text(r.bytes()?)?);
                }
                Request::Replace { names, generation }
            }
            _ => return None,
        };
        r.is_empty().then_some(q)
    }

    /// Whether the answer is one to this request. The owner's half is checked against the watch-only key.
    pub fn fits(&self, a: &Answer, watch: Option<&Watch>) -> bool {
        let owner = |c: &str| watch.and_then(|w| w.owner(c));
        match (self, a) {
            (Request::Watch { wallet }, Answer::Watch(w)) => w.wallet == *wallet && w.owner("chat/").is_some(),
            (Request::Everyday { .. }, Answer::Everyday(b)) => crate::seal::Pair::from(&b.key).is_some(),
            (Request::Sign { context, text }, Answer::Signature(s)) => {
                owner(context).is_some_and(|o| signed(&o, &text_hash(context, text), s))
            }
            (Request::Replace { names, generation }, Answer::Replaced(rows)) => {
                let good = |(name, row): (&String, &Both)| {
                    let Some((w, o)) = watch.zip(owner(name)) else { return false };
                    let owners = Owners { m: 1, seeds: vec![(o, owner_hash(w, name))] };
                    row.generation == *generation && row.holds(w.wallet, name, &owners)
                };
                names.len() == rows.len() && names.iter().zip(rows).all(good)
            }
            _ => false,
        }
    }
}

impl Answer {
    pub fn write(&self) -> Vec<u8> {
        match self {
            Answer::Watch(w) => [&[0], &w.wallet.to_be_bytes()[..], &w.key, &w.chain, &w.hash_owner].concat(),
            Answer::Everyday(b) => [&[1], &b.key[..], &b.chain].concat(),
            Answer::Signature(s) => [&[2], &s[..]].concat(),
            Answer::Replaced(rows) => {
                let mut w = Writer(vec![3]);
                rows.iter().for_each(|b| w.bytes(&b.write()));
                w.0
            }
        }
    }

    pub fn read(b: &[u8]) -> Option<Answer> {
        let mut r = Reader(b);
        let a = match r.byte()? {
            0 => Answer::Watch(Watch {
                wallet: u32::from_be_bytes(r.array()?),
                key: r.array()?,
                chain: r.array()?,
                hash_owner: r.array()?,
            }),
            1 => Answer::Everyday(Branch { key: r.array()?, chain: r.array()? }),
            2 => Answer::Signature(r.array()?),
            3 => {
                let mut rows = vec![];
                while !r.is_empty() {
                    rows.push(Both::read(r.bytes()?)?);
                }
                Answer::Replaced(rows)
            }
            _ => return None,
        };
        r.is_empty().then_some(a)
    }
}

/// Stands in for the device where there is none. A seed in a phone is what the device is there to avoid, so this is
/// for trying things out with words that everybody knows.
pub struct SoftDevice(pub [u8; 64]);

impl SoftDevice {
    /// After somebody approved it. It refuses what the firmware refuses.
    pub fn answer(&self, q: &Request, random: Random) -> Result<Answer, String> {
        let seed = &self.0;
        Ok(match q {
            Request::Watch { wallet } => {
                if !WALLETS.contains(wallet) {
                    return Err("the device doesn’t give this key".into());
                }
                Answer::Watch(Branch::watch(seed, *wallet))
            }
            Request::Everyday { wallet, generation } => {
                if !matches!(*wallet, CHAT | SEAL) || *generation > GENERATIONS {
                    return Err("the device doesn’t give this key".into());
                }
                Answer::Everyday(Branch::everyday(seed, *wallet, *generation))
            }
            Request::Sign { context, text } => {
                if !is_context(context) || !is_text(text) {
                    return Err("the device can’t show this text".into());
                }
                Answer::Signature(Branch::owner(seed, CHAT, context).sign(&text_hash(context, text), random))
            }
            Request::Replace { names, generation } => {
                if !names.iter().all(|n| is_context(n)) || !(1..=GENERATIONS).contains(generation) {
                    return Err("the device doesn’t sign this".into());
                }
                Answer::Replaced(rows::all(seed, CHAT, *generation, names, random)?)
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tree::replace_hash;

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    /// Against docs/examples.json in the Allodial Key repository. It has them for wallet 0.
    #[test]
    fn signs_as_the_device_does() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        let h = text_hash("shop.example", "hello");
        assert_eq!(hex(&h), "7163963765d4fab8fa677aa45a2693dac6bc6b2b608aab114ba08dc41267d545");
        let s = Branch::owner(&seed, 0, "shop.example").sign(&h, &mut |b| b.fill(0));
        let want = "f601a947ee9004ae902cc248a495c1443463a3fa364c09fbbad44cee8003ca2dd366cf2c3c8f8310555eeea481bf5e9e\
                    69e72c88ea50d123864751cb7492bc2c";
        assert_eq!(hex(&s), want);
        let next = Branch::everyday(&seed, 0, 1);
        let (key, half) = (next.at("shop.example").point, next.half("shop.example"));
        assert_eq!(hex(&key), "f425edcf748873b6f30922f9d1d8edf34c96cfebbf372673eab8c4222a7271ed");
        assert_eq!(hex(&half), "ebb73dc2acbf01ba831cb93209011b5e5eb5ad3f8b84947f088fec6ef12186de");
        let h = replace_hash("shop.example", 1, &key, &half);
        assert_eq!(hex(&h), "ab8cec114e91a0d4789c3333fb61bf2c31d9e4841adb20e9ce90e71024306d78");
    }

    /// Prints cases for tests/allodial_key.py, which holds them against the Python in the Allodial Key repository.
    #[test]
    #[ignore = "needs the Allodial Key repository"]
    fn cases_for_allodial_key() {
        let mut n = 0u64;
        let mut random = |b: &mut [u8]| {
            n += 1;
            b.iter_mut().zip(crate::seal::hash("cases", &[&n.to_be_bytes()]).iter().cycle()).for_each(|(b, x)| *b = *x);
        };
        for i in 0..200u32 {
            let mut b = [0; 4];
            random(&mut b);
            let words = if i % 2 == 0 {
                ABOUT
            } else {
                "legal winner thank year wave sausage worth useful legal winner thank yellow"
            };
            let seed = suite_core::keys::seed(words).unwrap();
            let (wallet, context) = (if i % 3 == 0 { SEAL } else { CHAT }, format!("chat/ana/{}", hex(&b)));
            let text = crate::prove::text(&format!("case {i} of \"many\""), &[i as u8; 8]);
            let owner = Branch::owner(&seed, wallet, &context);
            let next = Branch::everyday(&seed, wallet, i % 5 + 1);
            let (everyday, half) = (next.at(&context).point, next.half(&context));
            let signed = owner.sign(&text_hash(&context, &text), &mut random);
            let replaced = owner.sign(&replace_hash(&context, i % 5 + 1, &everyday, &half), &mut random);
            let w = Branch::watch(&seed, wallet);
            let (o, s, g, e, r) =
                (hex(&owner.point), hex(&signed), i % 5 + 1, hex(&[everyday, half].concat()), hex(&replaced));
            println!("X|{words}|{wallet}|{context}|{text}|{o}|{s}|{g}|{e}|{r}|{}|{}", hex(&w.chain), hex(&w.key));
        }
    }

    #[test]
    fn answers_fit_their_requests() {
        let d = SoftDevice(suite_core::keys::seed(ABOUT).unwrap());
        let mut random = |b: &mut [u8]| b.fill(7);
        let Ok(Answer::Watch(watch)) = d.answer(&Request::Watch { wallet: CHAT }, &mut random) else { panic!() };
        let sign = |t: &str| Request::Sign { context: "chat/ana/x".into(), text: t.into() };
        let all = [
            Request::Watch { wallet: CHAT },
            Request::Watch { wallet: WALLETS[1] },
            Request::Everyday { wallet: CHAT, generation: 3 },
            Request::Everyday { wallet: SEAL, generation: 0 },
            sign("Prove it"),
            sign("Prove it."),
            Request::Replace { names: vec!["chat/ana/x".into(), "chat/ben/y".into()], generation: 1 },
            Request::Replace { names: vec!["chat/ana/x".into(), "chat/ben/y".into()], generation: 2 },
        ];
        for (i, q) in all.iter().enumerate() {
            assert_eq!(Request::read(&q.write()).as_ref(), Some(q));
            let a = d.answer(q, &mut random).unwrap();
            assert!(Answer::read(&a.write()) == Some(a.clone()));
            for (k, other) in all.iter().enumerate() {
                let two_branches = matches!((q, other), (Request::Everyday { .. }, Request::Everyday { .. }));
                assert_eq!(other.fits(&a, Some(&watch)), i == k || two_branches, "{i} {k}");
            }
        }
        assert!(d.answer(&Request::Everyday { wallet: 0, generation: 0 }, &mut random).is_err());
        assert!(d.answer(&sign("sign in challenge 00"), &mut random).is_err());
    }
}
