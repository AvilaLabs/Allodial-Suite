//! What tells a contact that somebody has a new everyday key, signed with both of the owner keys from the first day:
//!
//!   row 2   = 2 || generation (num) || new everyday key (32) || its hash-based half (32) || height (0 to 8) || way up (32 each)
//!               || seeds (1) || for each: hash_owner (32) || blind (32) || curve signature (64) || hash-based signature (17,088)
//!
//! The curve signature is over the change of this one contact. There is only one hash-based signature for all contacts, over the top of a
//! tree that has the change of each in it, and the way up leads there from the reader's own. PROTOCOL.md section 15 of Allodial Key has the
//! rules. The name and the wallet aren't in a row, so whoever reads it takes those of the first day.

use crate::kin::{hidden, Owners};
use crate::seal::{signed, Key, Point, Random};
use crate::tree::{replace_hash, Branch, Owner, Renewal, GENERATIONS};
use std::collections::BTreeSet;
use suite_core::crypto::{sha256, th};
use suite_core::slhdsa;
use suite_core::wire::{Reader, Writer};

const HEIGHT_MOST: usize = 8;
/// So many names fit under one approval.
pub const NAMES_MOST: usize = 1 << HEIGHT_MOST;
/// The kind of row, which is its first byte.
pub const BOTH: u8 = 2;
/// The most that a row with one seed can have.
pub const ROW_MOST: usize = 1 + 2 + 64 + 1 + HEIGHT_MOST * 32 + 1 + 128 + slhdsa::SIGNATURE;

/// What one seed has signed.
#[derive(Clone, PartialEq, Eq)]
pub struct Seal {
    pub hash_owner: Key,
    pub blind: Key,
    pub curve: [u8; 64],
    pub hash: Vec<u8>,
}

#[derive(Clone, PartialEq, Eq)]
pub struct Both {
    pub generation: u32,
    pub key: Point,
    pub half: Key,
    pub up: Vec<Key>,
    pub seals: Vec<Seal>,
}

impl std::fmt::Debug for Both {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Both({}, {:02x?}, {} seeds)", self.generation, &self.key[..4], self.seals.len())
    }
}

fn leaf(change: &Key) -> Key {
    th("authority/v0/rows-leaf", &[change])
}

/// The two are put in order first, so nobody has to say which one is left.
fn node(a: &Key, b: &Key) -> Key {
    th("authority/v0/rows-node", &[a.min(b), a.max(b)])
}

/// What the hash-based key signs for all of them.
fn over(wallet: u32, top: &Key) -> Key {
    th("authority/v0/rows", &[&wallet.to_be_bytes(), top])
}

/// The top of the tree, and for each change the way there. One that is left over goes up as it is.
pub fn tree(changes: &[Key]) -> (Key, Vec<Vec<Key>>) {
    let mut row: Vec<Key> = changes.iter().map(leaf).collect();
    let mut ways = vec![vec![]; row.len()];
    let mut height = 0;
    while row.len() > 1 {
        for (i, way) in ways.iter_mut().enumerate() {
            way.extend(row.get(i >> height ^ 1));
        }
        row = row.chunks(2).map(|p| p.get(1).map_or(p[0], |b| node(&p[0], b))).collect();
        height += 1;
    }
    (row.first().copied().unwrap_or_default(), ways)
}

impl Both {
    pub fn write(&self) -> Vec<u8> {
        let mut w = Writer::default();
        w.byte(BOTH);
        w.num(self.generation.into());
        w.raw(&self.key);
        w.raw(&self.half);
        w.byte(self.up.len() as u8);
        self.up.iter().for_each(|k| w.raw(k));
        w.byte(self.seals.len() as u8);
        for s in &self.seals {
            w.raw(&s.hash_owner);
            w.raw(&s.blind);
            w.raw(&s.curve);
            w.raw(&s.hash);
        }
        w.0
    }

    pub fn read(b: &[u8]) -> Option<Both> {
        let mut r = Reader(b);
        r.byte().filter(|k| *k == BOTH)?;
        let generation = r.num()?.try_into().ok().filter(|g| (1..=GENERATIONS).contains(g))?;
        let (key, half) = (r.array()?, r.array()?);
        let height = r.byte().filter(|h| usize::from(*h) <= HEIGHT_MOST)?;
        let up = (0..height).map(|_| r.array()).collect::<Option<_>>()?;
        let seeds = r.byte().filter(|n| *n > 0)?;
        let seal = |r: &mut Reader| {
            let (hash_owner, blind, curve) = (r.array()?, r.array()?, r.array()?);
            let (hash, rest) = r.0.split_at_checked(slhdsa::SIGNATURE)?;
            r.0 = rest;
            Some(Seal { hash_owner, blind, curve, hash: hash.to_vec() })
        };
        let seals = (0..seeds).map(|_| seal(&mut r)).collect::<Option<_>>()?;
        r.is_empty().then_some(Both { generation, key, half, up, seals })
    }

    /// The first signature on its own, with the half that it is for. It fits into one block with everything else that a hello says.
    pub fn renewal(&self) -> Renewal {
        let curve = self.seals.first().map_or([0; 64], |s| s.curve);
        [&self.half[..], &curve].concat().try_into().expect("both")
    }

    /// The hash of a row, by which a shorter message can name it.
    pub fn sum(&self) -> Key {
        sha256(&self.write())
    }

    /// Whether enough of the owners have signed that this is the key of the person with this name. One wrong signature makes all of it
    /// worthless. What takes long comes last, so somebody without the curve key can't keep a phone busy.
    pub fn holds(&self, wallet: u32, context: &str, owners: &Owners) -> bool {
        let change = replace_hash(context, self.generation, &self.key, &self.half);
        let mut who = BTreeSet::new();
        for s in &self.seals {
            let of = hidden(&s.blind, &s.hash_owner);
            let Some(i) = owners.seeds.iter().position(|(_, h)| *h == of) else { return false };
            if !who.insert(i) || !signed(&owners.seeds[i].0, &change, &s.curve) {
                return false;
            }
        }
        let top = self.up.iter().fold(leaf(&change), |a, b| node(&a, b));
        who.len() >= owners.m.into() && self.seals.iter().all(|s| verify(&s.hash_owner, &over(wallet, &top), &s.hash))
    }
}

#[cfg(not(test))]
use slhdsa::verify;

#[cfg(test)]
fn verify(hash_owner: &Key, message: &[u8], signature: &[u8]) -> bool {
    match *hash_owner == quick::HASH_OWNER {
        true => signature == quick::sign(message),
        false => slhdsa::verify(hash_owner, message, signature),
    }
}

/// For the simulations of groups, in which thousands of phones are replaced. Their second owner key signs with a plain hash, since the real
/// one takes long. Only the unit tests of this crate know it.
#[cfg(test)]
pub(crate) mod quick {
    use super::*;
    use crate::seal::Pair;

    pub const HASH_OWNER: Key = [0xaa; 32];

    pub fn sign(message: &[u8]) -> Vec<u8> {
        sha256(message).repeat(slhdsa::SIGNATURE / 32 + 1)[..slhdsa::SIGNATURE].to_vec()
    }

    fn blind(context: &str) -> Key {
        sha256(context.as_bytes())
    }

    /// The two owner keys, as they are on a card.
    pub fn owned(owner: &Pair, context: &str) -> (Point, Key) {
        (owner.point, hidden(&blind(context), &HASH_OWNER))
    }

    pub fn row(owner: &Pair, context: &str, generation: u32, key: Point, random: Random) -> Both {
        let half = [9; 32];
        let change = replace_hash(context, generation, &key, &half);
        let hash = sign(&over(crate::tree::CHAT, &leaf(&change)));
        let seal = Seal { hash_owner: HASH_OWNER, blind: blind(context), curve: owner.sign(&change, random), hash };
        Both { generation, key, half, up: vec![], seals: vec![seal] }
    }
}

/// The rows for all of these names, made from the words. The hash-based signature takes about a second.
pub fn all(
    seed: &[u8; 64],
    wallet: u32,
    generation: u32,
    names: &[String],
    random: Random,
) -> Result<Vec<Both>, String> {
    if names.is_empty() || names.len() > NAMES_MOST {
        return Err("You can approve 1 to 256 people at a time.".into());
    }
    let (watch, branch) = (Branch::watch(seed, wallet), Branch::everyday(seed, wallet, generation));
    let keys: Vec<_> = names.iter().map(|n| (branch.at(n).point, branch.half(n))).collect();
    let changes: Vec<Key> = names.iter().zip(&keys).map(|(n, (k, h))| replace_hash(n, generation, k, h)).collect();
    let (top, ways) = tree(&changes);
    let (secret, message) = (suite_core::keys::hash_owner(seed, wallet), over(wallet, &top));
    let mut more = [0; 16];
    random(&mut more);
    let hash = secret.sign(&watch.hash_owner, &message, &more);
    // A fault while signing could make a key that is only for one use sign two things. So nothing leaves before a second one is the same.
    if hash != secret.sign(&watch.hash_owner, &message, &more) || !slhdsa::verify(&watch.hash_owner, &message, &hash) {
        return Err("This device made a mistake while signing. Try again.".into());
    }
    let mut rows = vec![];
    for (i, up) in ways.into_iter().enumerate() {
        let (name, change, (key, half)) = (&names[i], &changes[i], keys[i]);
        let owner = Branch::owner(seed, wallet, name);
        let curve = owner.sign(change, random);
        if watch.owner(name) != Some(owner.point) || !signed(&owner.point, change, &curve) {
            return Err("This device made a mistake while signing. Try again.".into());
        }
        let (blind, hash) = (crate::kin::blind(&watch, name), hash.clone());
        rows.push(Both {
            generation,
            key,
            half,
            up,
            seals: vec![Seal { hash_owner: watch.hash_owner, blind, curve, hash }],
        });
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kin::owner_hash;
    use crate::tree::Watch;
    use suite_core::keys::PAY;

    const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    fn owners(w: &Watch, name: &str) -> Owners {
        Owners { m: 1, seeds: vec![(w.owner(name).unwrap(), owner_hash(w, name))] }
    }

    /// Against docs/examples.json in the Allodial Key repository.
    #[test]
    fn same_rows_as_allodial_key() {
        let seed = suite_core::keys::seed(ABOUT).unwrap();
        let names = ["pay/ana/m3x8p5tz", "pay/ben/k7q2m4xa", "pay/cem/r6w9n2hd"].map(String::from);
        let rows = all(&seed, PAY, 1, &names, &mut |b| b.fill(0)).unwrap();
        let sums: Vec<String> = rows.iter().map(|r| hex(&r.sum())).collect();
        assert_eq!(sums[0], "92025d2e1aa5fae57e59930c8d370ee068b78436f925d2512d3970ae4df74515");
        assert_eq!(sums[1], "3fdf6cf5bb476b13839f3a2e6c56882cb871595e0882494d26b274e2ec9b4e12");
        let watch = Branch::watch(&seed, PAY);
        for (name, row) in names.iter().zip(&rows) {
            assert_eq!(Both::read(&row.write()).as_ref(), Some(row));
            assert!(row.holds(PAY, name, &owners(&watch, name)));
        }

        // Nothing counts that is for somebody else, for another app, or by half.
        let (name, row, of) = (&names[1], &rows[1], owners(&watch, &names[1]));
        assert!(!row.holds(PAY, &names[0], &owners(&watch, &names[0])));
        assert!(!row.holds(PAY, &names[0], &of) && !row.holds(crate::tree::CHAT, name, &of));
        let wrong: [fn(&mut Both); 8] = [
            |r| r.seals[0].hash[9000] ^= 1,
            |r| r.seals[0].curve[40] ^= 1,
            |r| r.seals[0].blind[0] ^= 1,
            |r| r.up[1][3] ^= 1,
            |r| r.half[0] ^= 1,
            |r| r.generation = 2,
            |r| r.seals.clear(),
            |r| r.seals.push(r.seals[0].clone()),
        ];
        for (i, change) in wrong.iter().enumerate() {
            let mut r = row.clone();
            change(&mut r);
            assert!(!r.holds(PAY, name, &of), "{i}");
        }
        assert!(!row.holds(PAY, name, &Owners { m: 2, seeds: [&of.seeds[..], &[([7; 32], [7; 32])]].concat() }));
        let b = row.write();
        assert!(
            b.len() <= ROW_MOST && [&b[..], &[0]].concat().len() > b.len() && Both::read(&b[..b.len() - 1]).is_none()
        );
        assert!(Both::read(&[&b[..], &[0]].concat()).is_none());
    }

    #[test]
    fn trees_of_every_size() {
        for n in 1..=256_usize {
            let changes: Vec<Key> = (0..n).map(|i| sha256(&i.to_be_bytes())).collect();
            let (top, ways) = tree(&changes);
            assert!(ways.iter().all(|w| w.len() <= HEIGHT_MOST));
            for (c, way) in changes.iter().zip(&ways) {
                assert_eq!(way.iter().fold(leaf(c), |a, b| node(&a, b)), top);
            }
        }
    }
}
