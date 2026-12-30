//! What the program asks a signing device for, and a device made of software that answers the same way.
//!
//! The requests are four of those in Allodial Key's DESIGN.md section 7, and nothing in the firmware has to change for
//! them. The program never sees the seed. Somebody has to approve each request on the device, so an answer can
//! take long or never come.

use crate::cbor::Value;
use crate::kin::{blind, owner_hash, Owners};
use crate::rows::{self, Both, Seal};
use crate::seal::{curve, signed, Key, Random};
use crate::tree::{is_context, is_text, replace_hash, text_hash, Branch, Owner, Watch, CHAT, GENERATIONS, SEAL};
use secp256k1::{PublicKey, Scalar};
use suite_core::crypto::th;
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

// ---- through Allodial Key on the same phone (PROTOCOL.md section 14 there) --------------------------------

/// What is in front of the result: the mark of each seed that the device has, and a byte for where it comes from.
pub struct Reply {
    pub marks: Vec<[u8; 8]>,
    pub result: Value,
}

impl Reply {
    /// The raw answer of the key app. Where the seeds come from is for a person who moves their files, and nothing here depends on it.
    pub fn read(b: &[u8]) -> Option<Reply> {
        let (&[version, n], rest) = b.split_first_chunk::<2>()?;
        let (seeds, result) = rest.split_at_checked(usize::from(n) * 9)?;
        let marks = seeds.chunks(9).map(|c| c[..8].try_into().expect("eight")).collect();
        (version == 1 && n > 0).then_some(Reply { marks, result: Value::read(result)? })
    }
}

/// The random number for the `i`th signature of `authority_replace_many`.
fn many_random(random: &Key, i: usize) -> Key {
    th("authority/v0/many-random", &[random, &(i as u32).to_be_bytes()])
}

/// Whether the device's own part and our random number are both in the signature (DESIGN.md section 8).
fn holds_ours(point: &[u8; 33], random: &Key, signature: &[u8; 64]) -> bool {
    let nonce = || {
        let tweak = Scalar::from_be_bytes(th("s2c/schnorr/point", &[point, random])).ok()?;
        PublicKey::from_slice(point).ok()?.add_exp_tweak(curve(), &tweak).ok()
    };
    nonce().is_some_and(|n| n.serialize()[1..] == signature[..32])
}

/// A name of the device's table, without what stands in front of it in every wallet.
fn short(name: &str) -> Option<&str> {
    name.strip_prefix("chat/")
}

impl Request {
    /// Whether it takes a random number of ours, which the device's signatures have to have in them.
    pub fn is_random(&self) -> bool {
        matches!(self, Request::Sign { .. } | Request::Replace { .. })
    }

    /// The names of a replacement, in the order in which the device takes them.
    fn sorted(names: &[String]) -> Vec<usize> {
        let mut order: Vec<usize> = (0..names.len()).collect();
        order.sort_by(|a, b| names[*a].cmp(&names[*b]));
        order
    }

    /// What Allodial Key is asked. `own` is our watch-only key for Messages, which a replacement needs. The same `random` gives the same bytes.
    pub fn ask(&self, own: Option<&Watch>, random: &Key) -> Option<Vec<u8>> {
        let num = |n: u32| Value::Num(n.into());
        let text = |s: &str| Value::Text(s.into());
        let (method, params) = match self {
            Request::Watch { wallet } => ("authority_get_watchonly", Value::map([("wallet", num(*wallet))])),
            Request::Everyday { wallet, generation } => {
                ("authority_get_everyday", Value::map([("wallet", num(*wallet)), ("generation", num(*generation))]))
            }
            Request::Sign { context, text: message } => (
                "authority_sign",
                Value::map([
                    ("wallet", num(CHAT)),
                    ("context", text(context)),
                    ("message", text(message)),
                    ("entropies", Value::List(vec![Value::bytes(random)])),
                ]),
            ),
            Request::Replace { names, generation } => {
                let own = own?;
                let who = Self::sorted(names);
                let who = who.iter().map(|i| Some(Value::List(vec![text(short(&names[*i])?), Value::Num(1)])));
                let key = [&own.chain[..], &own.key, &own.hash_owner].map(Value::bytes).to_vec();
                let wallet = Value::map([
                    ("wallet", num(CHAT)),
                    ("generation", num(*generation)),
                    ("keys", Value::List(vec![Value::List(key)])),
                ]);
                let params = Value::map([
                    ("names", Value::List(who.collect::<Option<_>>()?)),
                    ("wallets", Value::List(vec![wallet])),
                    ("random", Value::bytes(random)),
                    ("signers", Value::List(vec![Value::Num(1)])),
                ]);
                ("authority_replace_many", params)
            }
        };
        Some(Value::map([("method", text(method)), ("params", params)]).write())
    }

    /// Reads the result of the key app for this request and checks everything that can be checked, with the random number that went with it.
    pub fn answered(&self, result: &Value, own: Option<&Watch>, random: &Key) -> Option<Answer> {
        let answer = match self {
            Request::Watch { wallet } => {
                let [chain, key, hash_owner] = result.fields(["chain_code", "pubkey", "hash_owner"])?;
                // The answer doesn't say which wallet it is of. That is the one that was asked for.
                let (key, chain, hash_owner) = (key.array()?, chain.array()?, hash_owner.array()?);
                Answer::Watch(Watch { wallet: *wallet, key, chain, hash_owner })
            }
            Request::Everyday { .. } => {
                let [branches] = result.fields(["branches"])?;
                let [one] = branches.items::<1>()?;
                let [chain, key] = one.items::<2>()?;
                Answer::Everyday(Branch { key: key.array()?, chain: chain.array()? })
            }
            Request::Sign { context, .. } => {
                let [signatures] = result.fields(["signatures"])?;
                let [one] = signatures.items::<1>()?;
                let [key, point, signature] = one.items::<3>()?;
                let (point, signature) = (point.array()?, signature.array()?);
                let ours = key.array::<32>()? == own?.owner(context)? && holds_ours(&point, random, &signature);
                Answer::Signature(ours.then_some(signature)?)
            }
            Request::Replace { names, generation } => {
                Answer::Replaced(replaced(result, own?, names, *generation, random)?)
            }
        };
        self.fits(&answer, own).then_some(answer)
    }
}

/// Puts the rows together from what came for them, in the order of `names`.
fn replaced(result: &Value, own: &Watch, names: &[String], generation: u32, random: &Key) -> Option<Vec<Both>> {
    let [keys, tops, rows] = result.fields(["keys", "tops", "rows"])?;
    let order = Request::sorted(names);
    let (keys, rows) = (keys.list()?, rows.list()?);
    if keys.len() != names.len() || rows.len() != names.len() {
        return None;
    }
    // One wallet and one seed.
    let [wallet] = tops.items::<1>()?;
    let [seed] = wallet.items::<1>()?;
    let [part, hash] = seed.items::<2>()?;
    let (part, hash): ([u8; 16], &[u8]) = (part.array()?, hash.raw()?);
    let randomizer = th("authority/v0/slh-dsa/randomizer", &[&part, &many_random(random, 0)]);
    if hash.len() != suite_core::slhdsa::SIGNATURE || hash[..16] != randomizer[..16] {
        return None;
    }
    let mut new = vec![];
    for (at, key) in order.iter().zip(keys) {
        let both: [u8; 64] = key.array()?;
        let (point, half): (Key, Key) = (both[..32].try_into().ok()?, both[32..].try_into().ok()?);
        new.push((&names[*at], point, half));
    }
    let changes: Vec<Key> = new.iter().map(|(n, k, h)| replace_hash(n, generation, k, h)).collect();
    let (_, ways) = rows::tree(&changes);
    let mut out: Vec<Option<Both>> = vec![None; names.len()];
    for (r, (((name, key, half), way), row)) in new.into_iter().zip(ways).zip(rows).enumerate() {
        let [one] = row.items::<1>()?;
        let [point, curve] = one.items::<2>()?;
        let (point, curve) = (point.array()?, curve.array()?);
        if !holds_ours(&point, &many_random(random, r + 1), &curve) {
            return None;
        }
        let (blind, hash) = (blind(own, name), hash.to_vec());
        let seals = vec![Seal { hash_owner: own.hash_owner, blind, curve, hash }];
        out[order[r]] = Some(Both { generation, key, half, up: way, seals });
    }
    out.into_iter().collect()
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

/// The answers in `device_examples` are those of Allodial Key's own code with its software device, for the public test words and the requests
/// that these tests make, with a random number of all sevens. The other values are from docs/examples.json in the Allodial Key repository.
#[cfg(test)]
mod key_app {
    use super::*;

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const NUMBER: Key = [7; 32];

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len() / 2).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).unwrap()).collect()
    }

    fn seed() -> [u8; 64] {
        suite_core::keys::seed(ABOUT).unwrap()
    }

    fn own() -> Watch {
        Branch::watch(&seed(), CHAT)
    }

    fn requests() -> [(Request, &'static [u8]); 4] {
        let sign = crate::prove::text("the new account number", &[9; 8]);
        let names = vec!["chat/ben/r6w9n2hd".into(), "chat/ana/k7q2m4xa".into()];
        [
            (Request::Watch { wallet: CHAT }, include_bytes!("device_examples/watch.bin")),
            (Request::Everyday { wallet: CHAT, generation: 1 }, include_bytes!("device_examples/everyday.bin")),
            (
                Request::Sign { context: "chat/ana/k7q2m4xa".into(), text: sign },
                include_bytes!("device_examples/sign.bin"),
            ),
            (Request::Replace { names, generation: 1 }, include_bytes!("device_examples/replace.bin")),
        ]
    }

    fn read(q: &Request, raw: &[u8]) -> Option<Answer> {
        q.answered(&Reply::read(raw)?.result, Some(&own()), &NUMBER)
    }

    #[test]
    fn what_the_key_app_answers() {
        let seed = seed();
        for (q, raw) in requests() {
            let reply = Reply::read(raw).unwrap();
            // As `marks` under `phone_answers` in examples.json.
            assert_eq!(reply.marks.iter().map(|m| hex(m)).collect::<Vec<_>>(), ["0b64ebfc287ba56f"]);
            let a = read(&q, raw).unwrap();
            match (&q, a) {
                (Request::Watch { .. }, Answer::Watch(w)) => assert!(w == own()),
                (Request::Everyday { .. }, Answer::Everyday(b)) => assert!(b == Branch::everyday(&seed, CHAT, 1)),
                (Request::Sign { context, text }, Answer::Signature(s)) => {
                    assert!(signed(&own().owner(context).unwrap(), &text_hash(context, text), &s));
                }
                (Request::Replace { names, .. }, Answer::Replaced(rows)) => {
                    // In the order of the request, which isn't that of the device.
                    let branch = Branch::everyday(&seed, CHAT, 1);
                    for (name, row) in names.iter().zip(&rows) {
                        assert_eq!((row.key, row.half), (branch.at(name).point, branch.half(name)));
                    }
                }
                _ => panic!("another kind of answer"),
            }
            // Cut off, or with something behind it.
            for n in [0, 1, 2, 10, 11, 12, raw.len() / 2, raw.len() - 1] {
                assert!(read(&q, &raw[..n]).is_none(), "cut off at {n}");
            }
            assert!(read(&q, &[raw, &[0]].concat()).is_none());
            // Another version of the answer, and an answer to another request.
            assert!(Reply::read(&[&[2], &raw[1..]].concat()).is_none());
            for (other, _) in requests().iter().filter(|(o, _)| *o != q) {
                assert!(read(other, raw).is_none(), "{other:?} took the answer to {q:?}");
            }
        }
    }

    #[test]
    fn a_wrong_signature_or_random_number_is_refused() {
        for (q, raw) in requests().into_iter().filter(|(q, _)| q.is_random()) {
            let result = Reply::read(raw).unwrap().result;
            assert!(q.answered(&result, Some(&own()), &[8; 32]).is_none(), "{q:?}");
            // Without the watch-only key nothing can be checked, so nothing is taken.
            assert!(q.answered(&result, None, &NUMBER).is_none());
            // One bit anywhere in the last stretch, which is a signature, or the device's part of one.
            for back in [1, 33, 64] {
                let mut b = raw.to_vec();
                let at = b.len() - back;
                b[at] ^= 1;
                assert!(read(&q, &b).is_none(), "{q:?} {back}");
            }
        }
        // In the large one, the hash-based signature, which begins with our random number too.
        let [.., (q, raw)] = requests();
        let mut b = raw.to_vec();
        let at = b.len() / 2;
        b[at] ^= 1;
        assert!(read(&q, &b).is_none());
        // And a new key that isn't the one that was signed.
        let Value::Map(mut all) = Reply::read(raw).unwrap().result else { panic!() };
        let keys = &mut all.iter_mut().find(|(k, _)| k == "keys").unwrap().1;
        let Value::List(list) = keys else { panic!() };
        list.swap(0, 1);
        assert!(q.answered(&Value::Map(all), Some(&own()), &NUMBER).is_none());
    }

    /// The same keys as in docs/examples.json, `one_seed`, put into answers.
    #[test]
    fn keys_from_the_examples() {
        let watch = Value::map([
            ("chain_code", Value::bytes(&unhex("10010ec647a66a7795d0e932f3cbbe40f7d069ecd243bb8418d242256cfe916c"))),
            ("pubkey", Value::bytes(&unhex("03892126f9b62e826e4b3608d792cba1ccfd808981bfa56e19bc17abee69cc93bc"))),
            ("hash_owner", Value::bytes(&unhex("63b9541e78083324d5a4c34ef275347ae0f322ed278dfb94b2310966309d533d"))),
        ]);
        let q = Request::Watch { wallet: CHAT };
        let Some(Answer::Watch(w)) = q.answered(&watch, None, &NUMBER) else { panic!() };
        assert_eq!(
            hex(&w.owner("shop.example").unwrap()),
            "9010efa4bd4b895a833584a85f022daccf3ebb98db627ab4100aa78a5fabeff9"
        );
        // A point that isn't one.
        let wrong = Value::map([
            ("chain_code", Value::bytes(&[1; 32])),
            ("pubkey", Value::bytes(&[5; 33])),
            ("hash_owner", Value::bytes(&[1; 32])),
        ]);
        assert!(q.answered(&wrong, None, &NUMBER).is_none());
        let q = Request::Everyday { wallet: CHAT, generation: 0 };
        let branches = |n| {
            let one = Value::List(vec![Value::bytes(&[1; 32]), Value::bytes(&[2; 32])]);
            Value::map([("branches", Value::List(vec![one; n]))])
        };
        assert!(q.answered(&branches(1), None, &NUMBER).is_some());
        assert!(q.answered(&branches(0), None, &NUMBER).is_none() && q.answered(&branches(2), None, &NUMBER).is_none());
    }
}
