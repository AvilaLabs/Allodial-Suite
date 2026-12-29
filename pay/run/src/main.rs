//! Two made-up people with a wallet each, on a chain that exists only on this computer. They pay each other through Bitcoin Core.
//!
//!     pay /path/to/bin            shows a day in their life
//!     pay /path/to/bin -          takes the same commands from you, one in each line; `help` lists them

use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use suite_pay::address;
use suite_pay::purse::{Asked, Status};
use suite_pay::rail::{Cost, Id, Level, Rail, State, Want};
use suite_pay_run::person::Person;
use suite_pay_run::regtest::Core;
use suite_pay_run::{now, random};

/// Words from the examples of BIP39, which everybody knows. Nobody should ever have money on them.
const WORDS: [&str; 2] = [
    "legal winner thank year wave sausage worth useful legal winner thank yellow",
    "letter advice cage absurd amount doctor acoustic avoid letter advice cage above",
];
const NAMES: [&str; 2] = ["Ana", "Ben"];

const DAY: &str = "\
# Both get some coins from outside.
get ana 100000
get ben 60000
mine 1
show
# Ana pays Ben. It is on its way at once, in a block a little later, and settled after three.
ana pay 21000 Concert tickets
show
mine 1
show
mine 2
show
# Ben asks for money. Ana pays it with one step, and can't pay it twice.
ben ask 8500 Pizza
show
ana pay-request 1
ana pay-request 1
ben ask 90000 A bicycle
ana decline 2
mine 3
show
# The fee is too low, so nothing happens. Ana pays more for it.
floor 5000
ana pay 12000 Train
mine 6
show
ana raise 5 6000
mine 1
show
# This time Ben does not want to wait, and adds to the fee.
ana pay 14000 Books
mine 1
ben raise 6 9000
mine 1
show
# And one is stuck, and Ana takes it back.
ana pay 9000 Never mind
mine 6
ana back 7 7000
mine 3
show
floor 1000
# Ana's phone falls into a lake. The new one knows only the words.
ana lose
show
ana move
mine 1
ben pay 5000 For a new phone
mine 3
show
";

const HELP: &str = "\
ana pay SATS NOTE       pay the other one
ana ask SATS NOTE       ask for money
ana pay-request N       pay what was asked, by its number in `show`
ana decline N           say no, or withdraw one's own
ana raise N SATS        a higher fee for a payment, in sats for each 1000 vB
ana back N SATS         take a stuck payment back
ana lose                a new phone with nothing but the words
ana move                bring the money of the lost phone to the new one
get ana SATS            coins from outside
mine N                  so many blocks
floor SATS              the least that miners take, in sats for each 1000 vB
show                    what both of them see
quit";

struct Play {
    core: Core,
    root: PathBuf,
    people: Vec<Person>,
    phones: u8,
    /// Payments and requests in the order in which they came.
    payments: Vec<Id>,
    requests: Vec<Id>,
    floor: u64,
}

type Done = Result<(), Box<dyn std::error::Error>>;

fn seed(n: usize) -> [u8; 64] {
    suite_core::keys::seed(WORDS[n]).expect("these words are right")
}

/// 21000 as 21,000.
fn sats(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

fn said(s: Status, mine: bool) -> String {
    match s {
        Status::Waiting => "waits until they can take it".into(),
        Status::Ready => "they can take it now".into(),
        Status::Cancelled => "cancelled".into(),
        Status::Refused(b) => format!("not right: {b}"),
        Status::Is(State::OnItsWay { stuck, .. }) => match (stuck, mine) {
            (true, _) => "stuck, the fee is too low".into(),
            (_, true) => "on its way".into(),
            _ => "on its way, the sender could still take it back".into(),
        },
        Status::Is(State::InBlock(n)) => format!("in a block, {n} of 3"),
        Status::Is(State::Settled) => "settled".into(),
        Status::Is(State::TakingBack) => "being taken back".into(),
        Status::Is(State::TakenBack { .. }) => "taken back".into(),
    }
}

impl Play {
    fn new(bin: &Path) -> Result<Play, Box<dyn std::error::Error>> {
        let root = std::env::temp_dir().join(format!("pay-play-{}", std::process::id()));
        let core = Core::start(bin, &root.join("chain"), 7668)?;
        core.mine(110)?;
        let mut people = vec![];
        for n in 0..2 {
            let mut p = Person::new(&seed(n), &root.join(format!("phone{n}")), [n as u8 + 1; 32], &[core.node()])?;
            p.purse.contact(1 - n as u32, false, &mut random);
            people.push(p);
        }
        let mut p = Play { core, root, people, phones: 2, payments: vec![], requests: vec![], floor: 1_000 };
        p.look()?;
        Ok(p)
    }

    /// What one says reaches the other, and what waits goes to Bitcoin Core.
    fn talk(&mut self) -> Done {
        loop {
            let mut any = false;
            for n in 0..2 {
                for (_, b) in self.people[n].out()? {
                    any = true;
                    if let Err(e) = self.people[1 - n].purse.heard(n as u32, &b, now(), &mut random) {
                        println!("      {} got something that isn't right. {e}", NAMES[1 - n]);
                    }
                }
            }
            if !any {
                break;
            }
        }
        for p in &mut self.people {
            p.send()?;
        }
        for p in &self.people {
            let new: Vec<Id> = p.purse.payments().map(|x| *x.0).filter(|i| !self.payments.contains(i)).collect();
            self.payments.extend(new);
            let new: Vec<Id> = p.purse.requests().map(|x| *x.0).filter(|i| !self.requests.contains(i)).collect();
            self.requests.extend(new);
        }
        Ok(())
    }

    fn look(&mut self) -> Done {
        for p in &mut self.people {
            p.look(true)?;
        }
        self.talk()
    }

    fn act(&mut self, n: usize, want: Want, rate: Option<u64>, pays: Option<Id>, note: &str) -> Done {
        let p = &mut self.people[n];
        let q = p.purse.quote(&want, rate)?;
        let mark = match q.level() {
            Level::Fine => "",
            Level::High => ", which is a lot for this amount",
            Level::TooHigh => ", which is more than a quarter of the amount and would be confirmed once more",
        };
        println!("      {} sats and a fee of {} sats{mark}", sats(q.amount()), sats(q.fee()));
        p.purse.act(&want, &q, pays, note, true, now(), &mut random)?;
        self.talk()
    }

    fn show(&self) {
        for (n, p) in self.people.iter().enumerate() {
            let b = p.purse.rail.balance();
            print!("\n  {}   {} sats", NAMES[n], sats(b.have));
            if b.coming > 0 {
                print!(", and {} on their way", sats(b.coming));
            }
            if b.old > 0 {
                print!(", {} of them still in the account of the lost phone", sats(b.old));
            }
            println!();
            for (i, id) in self.payments.iter().enumerate() {
                let (Some(y), Some(s)) = (p.purse.payment(id), p.purse.status(id)) else { continue };
                let what = match (y.mine, y.found) {
                    (true, _) if y.who.is_none() => "moved",
                    (true, _) => "paid",
                    (_, true) => "from outside",
                    _ => "got",
                };
                println!("    payment {}  {what:<12} {:>7}  {:<16} {}", i + 1, sats(y.amount), y.note, said(s, y.mine));
            }
            for (i, id) in self.requests.iter().enumerate() {
                let (Some(q), Some(s)) = (p.purse.request(id), p.purse.asked(id)) else { continue };
                let what = if q.mine { "asked for" } else { "is asked for" };
                let s = match s {
                    Asked::Open => "open",
                    Asked::Declined => "declined",
                    Asked::Withdrawn => "withdrawn",
                    Asked::Paid(_) => "paid",
                };
                println!("    request {}  {what:<12} {:>7}  {:<16} {s}", i + 1, sats(q.amount), q.note);
            }
        }
        println!();
    }

    /// Miners with a least fee. Bitcoin Core on this chain takes everything, so the ones that pay too little are left out here.
    fn mine(&mut self, n: u32) -> Done {
        for _ in 0..n {
            let to = self.core.ask(&["-rpcwallet=bank", "getnewaddress"])?;
            let all = self.core.ask(&["getblocktemplate", "{\"rules\":[\"segwit\"]}"])?;
            // Each transaction in it with what it pays, alone or with what depends on it.
            let mut take = vec![];
            for part in all.split("\"txid\": \"").skip(1) {
                let id = &part[..64];
                let entry = self.core.ask(&["getmempoolentry", id])?;
                let rate = |size: &str, fee: &str| -> Option<u64> {
                    let number = |k: &str| entry.split(&format!("\"{k}\": ")).nth(1)?.split([',', '\n']).next();
                    let fee: u64 = number(fee)?.replace('.', "").parse().ok()?;
                    Some(fee * 1000 / number(size)?.parse::<u64>().ok()?)
                };
                let own = rate("vsize", "modified").unwrap_or(0);
                if own.max(rate("descendantsize", "descendant").unwrap_or(0)) >= self.floor {
                    take.push(format!("\"{id}\""));
                }
            }
            self.core.ask(&["generateblock", &to, &format!("[{}]", take.join(","))])?;
            self.core.filters()?;
            self.look()?;
        }
        Ok(())
    }

    fn run(&mut self, line: &str) -> Done {
        let w: Vec<&str> = line.split_whitespace().collect();
        let number = |i: usize| -> Result<u64, String> {
            w.get(i).and_then(|x| x.parse().ok()).ok_or_else(|| "a number is missing".to_string())
        };
        let who = |s: &str| NAMES.iter().position(|n| n.eq_ignore_ascii_case(s));
        match w[..] {
            ["show"] => self.show(),
            ["mine", _] => self.mine(number(1)?.min(1_000) as u32)?,
            ["floor", _] => self.floor = number(1)?,
            ["get", p, _] => {
                let n = who(p).ok_or("who?")?;
                let key = self.people[n].purse.rail.outside().ok_or("the wallet is still being brought back")?;
                self.people[n].write()?;
                self.core.fund(&address::show(&key), number(2)?)?;
            }
            [p, what, ..] => {
                let n = who(p).ok_or("who? `help` says what there is")?;
                let other = 1 - n as u32;
                let note = w.get(3..).unwrap_or_default().join(" ");
                let one = |all: &[Id]| -> Result<Id, String> {
                    all.get((number(2)? as usize).wrapping_sub(1))
                        .copied()
                        .ok_or_else(|| "there is no such number".into())
                };
                match what {
                    "pay" => self.act(
                        n,
                        Want::Pay { who: other, amount: number(2)? },
                        Some(self.floor.min(2_000)),
                        None,
                        &note,
                    )?,
                    "ask" => {
                        self.people[n].purse.ask(other, number(2)?, &note, now(), &mut random)?;
                        self.talk()?;
                    }
                    "pay-request" => {
                        let id = one(&self.requests)?;
                        let amount = self.people[n].purse.request(&id).ok_or("there is no such number")?.amount;
                        self.people[n].purse.quote_request(&id, None)?;
                        self.act(n, Want::Pay { who: other, amount }, Some(self.floor), Some(id), "")?;
                    }
                    "decline" => {
                        let id = one(&self.requests)?;
                        let p = &mut self.people[n].purse;
                        if p.request(&id).is_some_and(|q| q.mine) {
                            p.withdraw(&id)?;
                        } else {
                            p.decline(&id)?;
                        }
                        self.talk()?;
                    }
                    "raise" => self.act(n, Want::Raise(one(&self.payments)?), Some(number(3)?), None, "")?,
                    "back" => self.act(n, Want::TakeBack(one(&self.payments)?), Some(number(3)?), None, "")?,
                    "move" => self.act(n, Want::Move { all: true }, Some(self.floor), None, "To the new phone")?,
                    "lose" => {
                        self.phones += 1;
                        let folder = self.root.join(format!("phone{}", self.phones));
                        let mut p = Person::restore(&seed(n), &folder, [self.phones; 32], &[self.core.node()])?;
                        p.purse.contact(other, true, &mut random);
                        self.people[n] = p;
                        self.look()?;
                        self.look()?;
                    }
                    _ => return Err("`help` says what there is".into()),
                }
            }
            _ => println!("{HELP}"),
        }
        Ok(())
    }
}

impl Drop for Play {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn main() -> Done {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(bin) = args.first() else {
        println!("pay FOLDER-OF-BITCOIND [-]\n\n{HELP}");
        return Ok(());
    };
    println!("Starting a chain on this computer.");
    let mut play = Play::new(Path::new(bin))?;
    let typed = args.get(1).is_some_and(|a| a == "-");
    let lines: Box<dyn Iterator<Item = String>> = if typed {
        Box::new(std::io::stdin().lock().lines().map_while(|l| l.ok()))
    } else {
        Box::new(DAY.lines().map(String::from))
    };
    for line in lines {
        if line.trim() == "quit" {
            break;
        }
        if let Some(text) = line.strip_prefix('#') {
            println!("\n{}", text.trim());
        } else if !line.trim().is_empty() {
            if !typed {
                println!("  > {line}");
            }
            if let Err(e) = play.run(&line) {
                println!("      {e}");
            }
        }
        std::io::stdout().flush()?;
    }
    Ok(())
}
