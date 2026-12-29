//! The wallet against Bitcoin Core on a chain of its own. It needs a folder with bitcoind and bitcoin-cli:
//!
//!     PAY_CORE=/path/to/bin cargo test -p suite-pay-run --test core -- --include-ignored --test-threads=1

use hmac::{Hmac, Mac};
use sha2::Sha512;
use std::path::PathBuf;
use suite_pay::address;
use suite_pay::keys::Account;
use suite_pay::purse::Status;
use suite_pay::rail::{Id, Rail, State, Want, Why};
use suite_pay::tx::shown;
use suite_pay_run::person::Person;
use suite_pay_run::random;
use suite_pay_run::regtest::{coins, Core};

const WORDS: [&str; 2] = [
    "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
    "legal winner thank year wave sausage worth useful legal winner thank yellow",
];

fn seed(n: usize) -> [u8; 64] {
    suite_core::keys::seed(WORDS[n]).unwrap()
}

/// The key at the root of these words, as Bitcoin Core reads it. Nothing in the program can write a key like this.
fn root_key(seed: &[u8; 64]) -> String {
    let mut m = <Hmac<Sha512> as Mac>::new_from_slice(b"Bitcoin seed").unwrap();
    m.update(seed);
    let h = m.finalize().into_bytes();
    let mut b = vec![0x04, 0x35, 0x83, 0x94, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    b.extend(&h[32..]);
    b.push(0);
    b.extend(&h[..32]);
    b.extend(&suite_pay::tx::twice(&b.clone())[..4]);
    let mut digits: Vec<u32> = vec![];
    for x in b {
        let mut carry = u32::from(x);
        for d in &mut digits {
            carry += *d << 8;
            (*d, carry) = (carry % 58, carry / 58);
        }
        while carry > 0 {
            digits.push(carry % 58);
            carry /= 58;
        }
    }
    let signs = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    digits.iter().rev().map(|d| char::from(signs[*d as usize])).collect()
}

struct Try {
    core: Core,
    root: PathBuf,
    a: Person,
    b: Person,
}

impl Try {
    fn new(name: &str, port: u16) -> Try {
        let bin = PathBuf::from(std::env::var("PAY_CORE").expect("PAY_CORE is the folder with bitcoind"));
        let root = std::env::temp_dir().join(format!("pay-core-{name}"));
        let core = Core::start(&bin, &root.join("chain"), port).unwrap();
        core.mine(110).unwrap();
        let _ = std::fs::remove_dir_all(root.join("a"));
        let _ = std::fs::remove_dir_all(root.join("b"));
        let mut a = Person::new(&seed(0), &root.join("a"), [1; 32], &[core.node()]).unwrap();
        let mut b = Person::new(&seed(1), &root.join("b"), [2; 32], &[core.node()]).unwrap();
        a.purse.contact(1, false, &mut random);
        b.purse.contact(1, false, &mut random);
        let mut t = Try { core, root, a, b };
        t.look();
        t
    }

    fn talk(&mut self) {
        loop {
            let (x, y) = (self.a.out().unwrap(), self.b.out().unwrap());
            if x.is_empty() && y.is_empty() {
                break;
            }
            x.iter().for_each(|m| _ = self.b.purse.heard(1, &m.1, 0, &mut random));
            y.iter().for_each(|m| _ = self.a.purse.heard(1, &m.1, 0, &mut random));
        }
        self.a.write().unwrap();
        self.b.write().unwrap();
    }

    fn look(&mut self) {
        self.a.look(true).unwrap();
        self.b.look(true).unwrap();
        self.talk();
    }

    fn mine(&mut self, n: u32) {
        self.core.mine(n).unwrap();
        self.look();
    }

    /// Gives somebody a coin from outside.
    fn fund(&mut self, who: usize, sats: u64) {
        let key = Account::new(&seed(who), 0).address(false, 15);
        self.core.fund(&address::show(&key), sats).unwrap();
        self.mine(1);
    }

    fn act(&mut self, want: Want, rate: u64) -> Result<Id, Why> {
        let q = self.a.purse.quote(&want, Some(rate))?;
        self.a.purse.act(&want, &q, None, "", true, 0, &mut random)
    }

    /// The transactions that wait in Bitcoin Core.
    fn pool(&self) -> String {
        self.core.ask(&["getrawmempool"]).unwrap()
    }

    /// What Bitcoin Core finds for these words with nothing but the descriptors from docs/PAY.md.
    fn found(&self, who: usize, generation: u32) -> String {
        let root = root_key(&seed(who));
        let one = |c: u32| {
            let d = format!("tr({root}/86'/1'/{}'/{c}/*)", 806_589 + generation);
            let all = self.core.ask(&["getdescriptorinfo", &d]).unwrap();
            let sum = all.split("\"checksum\": \"").nth(1).unwrap()[..8].to_string();
            format!("{{\"desc\":\"{d}#{sum}\",\"range\":500}}")
        };
        let list = format!("[{},{}]", one(0), one(1));
        let all = self.core.ask(&["scantxoutset", "start", &list]).unwrap();
        all.split("\"total_amount\": ").nth(1).unwrap().split(['\n', ',']).next().unwrap().to_string()
    }
}

fn state(p: &Person, id: &Id) -> Option<Status> {
    p.purse.status(id)
}

fn waits(s: Option<Status>) -> bool {
    matches!(s, Some(Status::Is(State::OnItsWay { .. })))
}

#[test]
#[ignore = "needs Bitcoin Core"]
fn payments_through_bitcoin_core() {
    let mut t = Try::new("pay", 7660);
    t.fund(0, 100_000);
    t.fund(1, 50_000);
    assert_eq!((t.a.purse.rail.balance().have, t.b.purse.rail.balance().have), (100_000, 50_000));

    // It takes our transaction, from the sender and once more from the receiver.
    let one = t.act(Want::Pay { who: 1, amount: 20_000 }, 1_000).unwrap();
    assert_eq!(t.a.send().unwrap(), 1);
    t.talk();
    assert!(waits(state(&t.b, &one)));
    assert_eq!(t.b.send().unwrap(), 0, "it has it already");
    let first = shown(&t.a.purse.sends()[0].0);
    assert!(t.pool().contains(&first));
    let entry = t.core.ask(&["getmempoolentry", &first]).unwrap();
    assert!(entry.contains("\"vsize\": 154,") && entry.contains("\"base\": 0.00000154"), "{entry}");

    // A second one that spends what came back from the first, and then a higher fee for the first.
    t.act(Want::Pay { who: 1, amount: 30_000 }, 1_000).unwrap();
    assert_eq!(t.a.send().unwrap(), 1);
    t.act(Want::Raise(one), 5_000).unwrap();
    assert_eq!(t.a.send().unwrap(), 1, "Bitcoin Core lets it take the place of the other");
    t.talk();
    t.mine(1);
    assert_eq!(state(&t.b, &one), Some(Status::Is(State::InBlock(1))));
    assert_eq!(t.b.purse.rail.balance().have, 100_000);
    assert_eq!(t.pool(), "[\n]");

    // The receiver pulls one along.
    let three = t.act(Want::Pay { who: 1, amount: 10_000 }, 1_000).unwrap();
    t.a.send().unwrap();
    t.talk();
    let want = Want::Raise(three);
    let q = t.b.purse.quote(&want, Some(8_000)).unwrap();
    t.b.purse.act(&want, &q, None, "", true, 0, &mut random).unwrap();
    assert_eq!(t.b.send().unwrap(), 1);
    assert_eq!(t.pool().matches('"').count(), 4);
    t.mine(3);
    assert_eq!(state(&t.a, &three), Some(Status::Is(State::Settled)));

    // The fee that is usual now comes from the blocks.
    assert!(t.a.purse.rail.rate() >= 1_000);

    // Bitcoin Core finds the same money with the words alone.
    let have = (t.a.purse.rail.balance().have, t.b.purse.rail.balance().have);
    assert_eq!(t.found(0, 0), coins(have.0));
    assert_eq!(t.found(1, 0), coins(have.1));
}

#[test]
#[ignore = "needs Bitcoin Core"]
fn blocks_that_are_replaced() {
    let mut t = Try::new("replaced", 7662);
    t.fund(0, 100_000);
    t.fund(1, 50_000);
    let id = t.act(Want::Pay { who: 1, amount: 20_000 }, 1_000).unwrap();
    t.a.send().unwrap();
    t.talk();
    t.mine(2);
    assert_eq!(state(&t.b, &id), Some(Status::Is(State::InBlock(2))));
    // Two blocks go and three empty ones come.
    let height: u32 = t.core.ask(&["getblockcount"]).unwrap().parse().unwrap();
    let gone = t.core.ask(&["getblockhash", &(height - 1).to_string()]).unwrap();
    t.core.ask(&["invalidateblock", &gone]).unwrap();
    let to = t.core.ask(&["-rpcwallet=bank", "getnewaddress"]).unwrap();
    for _ in 0..3 {
        t.core.ask(&["generateblock", &to, "[]"]).unwrap();
    }
    t.core.filters().unwrap();
    t.look();
    assert!(waits(state(&t.a, &id)) && waits(state(&t.b, &id)));
    assert_eq!(t.b.purse.rail.balance().have, 50_000);
    t.a.send().unwrap();
    t.mine(3);
    assert_eq!(state(&t.b, &id), Some(Status::Is(State::Settled)));
    assert_eq!(t.b.purse.rail.balance().have, 70_000);
}

#[test]
#[ignore = "needs Bitcoin Core"]
fn stuck_and_lost() {
    let mut t = Try::new("stuck", 7664);
    t.fund(0, 100_000);
    // Bitcoin Core puts nothing with such a small fee into a block when it is told what the least is.
    let id = t.act(Want::Pay { who: 1, amount: 20_000 }, 1_000).unwrap();
    t.a.send().unwrap();
    t.talk();
    let to = t.core.ask(&["-rpcwallet=bank", "getnewaddress"]).unwrap();
    for _ in 0..6 {
        t.core.ask(&["generateblock", &to, "[]"]).unwrap();
    }
    t.core.filters().unwrap();
    t.look();
    assert_eq!(state(&t.a, &id), Some(Status::Is(State::OnItsWay { checked: true, stuck: true })));
    t.act(Want::TakeBack(id), 6_000).unwrap();
    assert_eq!(t.a.send().unwrap(), 1);
    t.talk();
    assert_eq!(state(&t.b, &id), Some(Status::Is(State::TakingBack)));
    t.mine(3);
    assert_eq!(state(&t.b, &id), Some(Status::Is(State::TakenBack { finally: true })));

    // The phone is lost. Another one has only the words, and finds the money and the way to go on.
    t.act(Want::Pay { who: 1, amount: 15_000 }, 1_000).unwrap();
    t.a.send().unwrap();
    t.talk();
    t.mine(1);
    let had = t.a.purse.rail.balance().have;
    let root = t.root.join("a2");
    let _ = std::fs::remove_dir_all(&root);
    t.a = Person::restore(&seed(0), &root, [3; 32], &[t.core.node()]).unwrap();
    t.a.purse.contact(1, true, &mut random);
    t.look();
    t.look();
    assert!(t.a.purse.sure());
    let b = t.a.purse.rail.balance();
    assert_eq!((b.have, b.old, t.a.purse.rail.generation()), (had, had, Some(1)));
    assert_eq!(
        t.a.purse.payments().filter(|p| p.1.mine).count(),
        2,
        "Ben has told what was paid and what was taken back"
    );
    t.act(Want::Move { all: true }, 1_000).unwrap();
    assert_eq!(t.a.send().unwrap(), 1);
    t.mine(1);
    assert_eq!(t.found(0, 0), "0.00000000");
    assert_eq!(t.found(0, 1), coins(t.a.purse.rail.balance().have));

    // And the notes are whole when it starts again.
    let have = t.a.purse.rail.balance();
    t.a = Person::open(&root, [3; 32], &[t.core.node()]).unwrap();
    assert_eq!(t.a.purse.rail.balance(), have);
}

/// Ten small things on a tab, one payment for all of them, and a phone that is lost after that.
#[test]
#[ignore = "needs Bitcoin Core"]
fn a_tab_through_bitcoin_core() {
    let mut t = Try::new("tab", 7670);
    t.fund(0, 100_000);
    t.a.purse.person(1, [2; 32]);
    t.b.purse.person(1, [1; 32]);
    t.a.purse.tab_limit(1, 50_000, &mut random).unwrap();
    t.b.purse.tab_limit(1, 50_000, &mut random).unwrap();
    t.talk();
    for n in 1..=10 {
        t.b.purse.tab_line(1, true, n * 500, "Coffee", 0, &mut random).unwrap();
    }
    t.talk();
    assert_eq!((t.a.purse.owed(1), t.b.purse.owed(1)), (Some(-27_500), Some(27_500)));
    let q = t.a.purse.quote(&Want::Pay { who: 1, amount: 27_500 }, Some(2_000)).unwrap();
    let id = t.a.purse.settle(1, 27_500, 11, &q, true, 0, &mut random).unwrap();
    assert_eq!(t.a.send().unwrap(), 1);
    t.talk();
    assert!(t.pool().contains('"') && t.a.purse.owed(1) == Some(-27_500));
    t.mine(1);
    assert_eq!((t.a.purse.owed(1), t.b.purse.owed(1)), (Some(0), Some(0)));

    let list = t.a.purse.listed()[0].1;
    let root = t.root.join("a2");
    let _ = std::fs::remove_dir_all(&root);
    t.a = Person::restore(&seed(0), &root, [3; 32], &[t.core.node()]).unwrap();
    t.a.purse.contact(1, true, &mut random);
    t.a.purse.person(1, [2; 32]);
    for _ in 0..3 {
        t.look();
    }
    assert_eq!((t.a.purse.owed(1), t.b.purse.owed(1)), (Some(0), Some(0)));
    assert_eq!((t.a.purse.whole(1, &list), t.a.purse.gave_wrong(1)), ([true, true], false));
    assert_eq!(t.a.purse.payment(&id).unwrap().purpose, suite_pay::purse::Purpose::Tab(0));
    t.a = Person::open(&root, [3; 32], &[t.core.node()]).unwrap();
    assert_eq!(t.a.purse.owed(1), Some(0));
}

/// Bitcoin Core makes the same addresses from the words.
#[test]
#[ignore = "needs Bitcoin Core"]
fn the_same_addresses() {
    let t = Try::new("same", 7666);
    for (n, generation) in [(0, 0), (1, 7)] {
        let account = Account::new(&seed(n), generation);
        let root = root_key(&seed(n));
        for change in [false, true] {
            let d = format!("tr({root}/86'/1'/{}'/{}/*)", 806_589 + generation, u8::from(change));
            let info = t.core.ask(&["getdescriptorinfo", &d]).unwrap();
            let sum = &info.split("\"checksum\": \"").nth(1).unwrap()[..8];
            let all = t.core.ask(&["deriveaddresses", &format!("{d}#{sum}"), "[0,49]"]).unwrap();
            for i in 0..50 {
                assert!(all.contains(&address::show(&account.address(change, i))), "{generation} {change} {i}");
            }
        }
    }
}
