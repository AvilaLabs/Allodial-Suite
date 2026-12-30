// A host that does its work badly, notes that stop in the middle, and a device. For the tests that go through whole programs.

#[derive(Clone)]
struct Dice(u64);

impl Dice {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn chance(&mut self, percent: u64) -> bool {
        self.next() % 100 < percent
    }
    fn fill(&mut self, b: &mut [u8]) {
        for c in b.chunks_mut(8) {
            let v = self.next().to_be_bytes();
            c.copy_from_slice(&v[..c.len()]);
        }
    }
}

#[derive(Default, Clone, Copy)]
struct Trouble {
    fail: u64,
    lose: u64,
    swap: u64,
    hide: u64,
    crash: u64,
}

/// The host as one of them sees it.
struct BadHost {
    real: Arc<MemoryHost>,
    trouble: Arc<Mutex<Trouble>>,
    dice: Mutex<Dice>,
    who: usize,
    /// Everything that anybody ever asked of the host, in this order, as one number.
    asked: Arc<Mutex<[u8; 32]>>,
}

impl BadHost {
    fn hears(&self, what: std::fmt::Arguments, body: &[u8]) {
        let mut all = self.asked.lock().unwrap();
        *all = sha256(&[&all[..], format!("{} {what} ", self.who).as_bytes(), body].concat());
    }

    fn through<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        let (p, a, b) = {
            let mut d = self.dice.lock().unwrap();
            (self.trouble.lock().unwrap().fail, d.chance(100) && d.next() % 100 < 50, d.next() % 100)
        };
        if b < p && a {
            return Err(Fail::Host("before".into()));
        }
        let r = f()?;
        if b < p {
            return Err(Fail::Host("after".into()));
        }
        Ok(r)
    }
}

impl Host for BadHost {
    fn now(&self) -> Result<u64> {
        self.hears(format_args!("now"), &[]);
        self.through(|| self.real.now())
    }
    fn put_block(&self, lane: Name, secret: [u8; 32], number: u32, block: &[u8]) -> Result<Put> {
        self.real.put_block(lane, secret, number, block)
    }
    fn get_blocks(&self, lanes: &[(Name, u32)]) -> Result<Blocks> {
        self.real.get_blocks(lanes)
    }
    fn put_common(&self, sheet: Sheet, number: u32, block: &[u8]) -> Result<Put> {
        self.hears(format_args!("put {sheet:?} {number}"), block);
        let (lose, t) = (self.trouble.lock().unwrap().lose, self.dice.lock().unwrap().next() % 100);
        if t < lose {
            return Ok(Put::Stored);
        }
        self.through(|| self.real.put_common(sheet, number, block))
    }
    fn get_common(&self, sheets: &[(Sheet, u32)]) -> Result<Blocks> {
        self.hears(format_args!("get {sheets:?}"), &[]);
        let t = *self.trouble.lock().unwrap();
        let mut b = self.through(|| self.real.get_common(sheets))?;
        let mut d = self.dice.lock().unwrap();
        for l in &mut b.lanes {
            if d.chance(t.hide) && !l.is_empty() {
                let i = d.below(l.len());
                l.remove(i);
            }
            if d.chance(t.swap) && l.len() > 1 {
                let i = d.below(l.len() - 1);
                let x = l[i].1.clone();
                l[i].1 = std::mem::replace(&mut l[i + 1].1, x);
            }
            if d.chance(t.swap) && !l.is_empty() {
                // One of them again, in the place of another.
                let (i, k) = (d.below(l.len()), d.below(l.len()));
                l[i].1 = l[k].1.clone();
            }
        }
        Ok(b)
    }
    fn put_piece(&self, name: Name, body: &[u8]) -> Result<Put> {
        self.hears(format_args!("put {name:?}"), body);
        self.through(|| self.real.put_piece(name, body))
    }
    fn get_piece(&self, name: Name) -> Result<Option<Vec<u8>>> {
        self.hears(format_args!("get {name:?}"), &[]);
        self.through(|| self.real.get_piece(name))
    }
    fn have(&self, names: &[Name]) -> Result<Vec<Have>> {
        self.hears(format_args!("have {names:?}"), &[]);
        self.through(|| self.real.have(names))
    }
    fn leave(&self, pieces: &[Remover], go: bool) -> Result<()> {
        self.hears(format_args!("leave {pieces:?} {go}"), &[]);
        self.through(|| self.real.leave(pieces, go))
    }
}

struct Notes {
    all: Mutex<BTreeMap<String, Vec<u8>>>,
    trouble: Arc<Mutex<Trouble>>,
    dice: Mutex<Dice>,
}

impl Keep for Notes {
    fn write(&self, changes: &[Change]) -> Result<()> {
        let (a, b) = {
            let mut d = self.dice.lock().unwrap();
            let p = self.trouble.lock().unwrap().crash;
            (d.chance(p), d.chance(p))
        };
        if a {
            return Err(Fail::Crash);
        }
        let mut all = self.all.lock().unwrap();
        for (k, v) in changes {
            match v {
                Some(v) => all.insert(k.clone(), v.clone()),
                None => all.remove(k),
            };
        }
        if b {
            return Err(Fail::Crash);
        }
        Ok(())
    }
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>> {
        Ok(self.all.lock().unwrap().get(key).cloned())
    }
}

fn open(notes: &Notes) -> Phone {
    let all = notes.all.lock().unwrap();
    let front = all.iter().filter(|(k, _)| !k.starts_with("p/")).map(|(k, v)| (k.clone(), v.clone()));
    Phone::open(front.collect(), &|k| all.contains_key(k)).expect("the notes")
}

fn given(device: &SoftDevice, requests: &[Request], random: &mut dyn FnMut(&mut [u8])) -> Vec<Answer> {
    requests.iter().map(|q| device.answer(q, random).unwrap()).collect()
}

fn give(a: Vec<Answer>, generation: u32, seal_generation: u32) -> Given {
    let [Answer::Watch(watch), Answer::Everyday(branch), Answer::Everyday(seal)] = &a[..] else { panic!() };
    Given {
        watch: watch.clone(),
        branch: branch.clone(),
        generation,
        old: None,
        seal: Given::seal(seal),
        seal_generation,
    }
}

const PACE: u64 = 2;
