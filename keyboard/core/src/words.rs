//! The words of a language and what tends to follow what. It is read where it lies: the file is mapped and never unpacked, so that it is
//! there at once and the phone can give its memory back whenever it wants. bin/pack.rs writes it.
//!
//! Every probability is a cost here, the negative natural logarithm, in steps of a twelfth.

use std::ops::Range;

pub const MAGIC: u32 = u32::from_le_bytes(*b"ALK2");
/// How many steps a cost of one has.
pub const STEPS: f32 = 12.0;
/// The bits of a word's number. The rest of the 32 is for its cost.
pub const ID_BITS: u32 = 18;
pub const ID: u32 = (1 << ID_BITS) - 1;
pub const NONE: u32 = u32::MAX;

/// Can be typed and is left alone, but is never suggested.
pub const HUSH: u8 = 1;
/// One of the words that a key for bitcoin can be written down with.
pub const SEED: u8 = 2;

/// The parts of the file, in their order.
pub const NODES: usize = 0;
pub const WORD_AT: usize = 1;
pub const TEXT: usize = 2;
pub const UNI: usize = 3;
pub const FLAGS: usize = 4;
pub const BI_AT: usize = 5;
pub const UNI_BACK: usize = 6;
pub const BI: usize = 7;
pub const BI_BACK: usize = 8;
pub const TRI_COUNT: usize = 9;
pub const TRI_AT: usize = 10;
pub const TRI: usize = 11;
pub const FIXES: usize = 12;
pub const SPELL: usize = 13;
pub const PARTS: usize = 14;
/// A cost for each letter after two others, where 26 is the edge of a word.
pub const SPELLS: usize = 27 * 27 * 27;
/// The first of the three words after a pair is written down once for this many pairs.
pub const BLOCK: usize = 32;

/// A letter as it stands in the tree: 0 to 25. Accents, hyphens and apostrophes aren't in it, so `cant` leads to `can't` too.
pub fn fold(c: char) -> Option<u8> {
    let c = match c {
        'a'..='z' => c,
        'A'..='Z' => c.to_ascii_lowercase(),
        'à'..='å' | 'À'..='Å' | 'ā' | 'Ā' | 'ă' | 'ą' => 'a',
        'ç' | 'Ç' | 'ć' | 'č' | 'Č' => 'c',
        'è'..='ë' | 'È'..='Ë' | 'ē' | 'ė' | 'ę' | 'ě' => 'e',
        'ì'..='ï' | 'Ì'..='Ï' | 'ī' | 'į' => 'i',
        'ñ' | 'Ñ' | 'ń' => 'n',
        'ò'..='ö' | 'Ò'..='Ö' | 'ø' | 'Ø' | 'ō' | 'œ' => 'o',
        'ù'..='ü' | 'Ù'..='Ü' | 'ū' => 'u',
        'ý' | 'ÿ' | 'Ý' => 'y',
        'š' | 'Š' | 'ś' | 'ß' => 's',
        'ž' | 'Ž' | 'ź' | 'ż' => 'z',
        'ł' | 'Ł' => 'l',
        _ => return None,
    };
    Some(c as u8 - b'a')
}

/// Marks that belong to a word without being in the tree.
pub fn silent(c: char) -> bool {
    matches!(c, '\'' | '-' | '.' | '\u{2019}')
}

pub fn fold_all(s: &str) -> Vec<u8> {
    s.chars().filter_map(fold).collect()
}

pub struct Words<'a> {
    nodes: &'a [u32],
    word_at: &'a [u32],
    text: &'a [u8],
    uni: &'a [u8],
    flags: &'a [u8],
    bi_at: &'a [u32],
    uni_back: &'a [u8],
    bi: &'a [u32],
    bi_back: &'a [u8],
    tri_count: &'a [u8],
    tri_at: &'a [u32],
    tri: &'a [u32],
    fixes: &'a str,
    spell: &'a [u8],
}

/// What stands before a word, looked up once for all the words that may come.
#[derive(Clone, Default, Debug)]
pub struct Before {
    bi: Range<usize>,
    bi_back: f32,
    tri: Range<usize>,
    tri_back: f32,
}

fn cost(q: u8) -> f32 {
    q as f32 / STEPS
}

fn numbers(b: &[u8]) -> Option<&[u32]> {
    // SAFETY: every four bytes are a number.
    let (a, m, z) = unsafe { b.align_to::<u32>() };
    (a.is_empty() && z.is_empty() && cfg!(target_endian = "little")).then_some(m)
}

fn find(list: &[u32], id: u32) -> Option<usize> {
    let i = list.partition_point(|e| e & ID < id);
    (i < list.len() && list[i] & ID == id).then_some(i)
}

impl<'a> Words<'a> {
    /// None if this isn't such a file. The parts are checked against each other, but not every number in them: it comes with the app.
    pub fn open(all: &'a [u8]) -> Option<Self> {
        let head = numbers(all.get(..4 + PARTS * 8)?)?;
        if head[0] != MAGIC {
            return None;
        }
        let part = |i: usize| all.get(head[1 + i * 2] as usize..)?.get(..head[2 + i * 2] as usize);
        let nums = |i: usize| numbers(part(i)?);
        let w = Words {
            nodes: nums(NODES)?,
            word_at: nums(WORD_AT)?,
            text: part(TEXT)?,
            uni: part(UNI)?,
            flags: part(FLAGS)?,
            bi_at: nums(BI_AT)?,
            uni_back: part(UNI_BACK)?,
            bi: nums(BI)?,
            bi_back: part(BI_BACK)?,
            tri_count: part(TRI_COUNT)?,
            tri_at: nums(TRI_AT)?,
            tri: nums(TRI)?,
            fixes: std::str::from_utf8(part(FIXES)?).ok()?,
            spell: part(SPELL)?,
        };
        let (n, b) = (w.uni.len(), w.bi.len());
        let fits = w.nodes.len() >= 4
            && n <= ID as usize - 3
            && w.word_at.len() == n + 1
            && w.word_at[n] as usize == w.text.len()
            && std::str::from_utf8(w.text).is_ok()
            && w.flags.len() == n
            && w.bi_at.len() == n + 4
            && w.bi_at[n + 3] as usize == b
            && w.uni_back.len() == n + 3
            && w.bi_back.len() == b
            && w.tri_count.len() == b
            && w.tri_at.len() == b / BLOCK + 1
            && w.spell.len() == SPELLS;
        fits.then_some(w)
    }

    pub fn len(&self) -> u32 {
        self.uni.len() as u32
    }

    pub fn is_empty(&self) -> bool {
        self.uni.is_empty()
    }

    /// Stands where a sentence begins.
    pub fn start(&self) -> u32 {
        self.len()
    }

    /// Stands for any number.
    pub fn number(&self) -> u32 {
        self.len() + 1
    }

    /// Stands for a word that isn't known.
    pub fn unknown(&self) -> u32 {
        self.len() + 2
    }

    pub fn nodes(&self) -> u32 {
        self.nodes.len() as u32 / 2 - 1
    }

    pub fn children(&self, n: u32) -> Range<u32> {
        let n = n as usize * 2;
        self.nodes[n] >> 5..self.nodes[n + 2] >> 5
    }

    pub fn letter(&self, n: u32) -> u8 {
        (self.nodes[n as usize * 2] & 31) as u8
    }

    pub fn child(&self, n: u32, letter: u8) -> Option<u32> {
        self.children(n).find(|c| self.letter(*c) == letter)
    }

    /// The words that end here.
    pub fn at(&self, n: u32) -> Range<u32> {
        let n = n as usize * 2 + 1;
        self.nodes[n] >> 14..self.nodes[n + 2] >> 14
    }

    /// The cost of all words together that go through here.
    pub fn mass(&self, n: u32) -> f32 {
        cost((self.nodes[n as usize * 2 + 1] & 255) as u8)
    }

    /// The cost of the likeliest word that goes through here.
    pub fn best(&self, n: u32) -> f32 {
        self.mass(n) + (self.nodes[n as usize * 2 + 1] >> 8 & 63) as f32 / 3.0
    }

    /// How unlikely it is that somebody made a word of these letters. `Zorvik` could be a name, and `bnrief` can't be.
    pub fn spelled(&self, folded: &[u8]) -> f32 {
        let (mut a, mut b, mut sum) = (26, 26, 0.0);
        for l in folded.iter().map(|l| *l as usize).chain([26]) {
            sum += cost(self.spell[(a * 27 + b) * 27 + l]);
            (a, b) = (b, l);
        }
        sum
    }

    pub fn walk(&self, folded: &[u8]) -> Option<u32> {
        folded.iter().try_fold(0, |n, l| self.child(n, *l))
    }

    pub fn text(&self, id: u32) -> &'a str {
        let i = id as usize;
        // SAFETY: `open` has checked all of it, and pack.rs only cuts between words.
        unsafe { std::str::from_utf8_unchecked(&self.text[self.word_at[i] as usize..self.word_at[i + 1] as usize]) }
    }

    /// The number of exactly this word.
    pub fn exact(&self, word: &str) -> Option<u32> {
        self.at(self.walk(&fold_all(word))?).find(|w| self.text(*w) == word)
    }

    pub fn flags(&self, id: u32) -> u8 {
        self.flags.get(id as usize).copied().unwrap_or(0)
    }

    pub fn hushed(&self, id: u32) -> bool {
        self.flags(id) & HUSH != 0
    }

    pub fn alone(&self, id: u32) -> f32 {
        cost(self.uni[id as usize])
    }

    fn after(&self, pair: usize) -> Range<usize> {
        let from = pair / BLOCK;
        let at =
            self.tri_at[from] as usize + self.tri_count[from * BLOCK..pair].iter().map(|c| *c as usize).sum::<usize>();
        at..at + self.tri_count[pair] as usize
    }

    /// `one` stands right before, and `two` before that.
    pub fn before(&self, two: u32, one: u32) -> Before {
        let most = self.len() + 2;
        if one > most {
            return Before::default();
        }
        let range = |w: u32| self.bi_at[w as usize] as usize..self.bi_at[w as usize + 1] as usize;
        let mut b = Before { bi: range(one), bi_back: cost(self.uni_back[one as usize]), tri: 0..0, tri_back: 0.0 };
        if two <= most {
            let r = range(two);
            if let Some(i) = find(&self.bi[r.clone()], one) {
                b.tri = self.after(r.start + i);
                b.tri_back = cost(self.bi_back[r.start + i]);
            }
        }
        b
    }

    pub fn cost(&self, b: &Before, id: u32) -> f32 {
        if let Some(i) = find(&self.tri[b.tri.clone()], id) {
            return cost((self.tri[b.tri.start + i] >> ID_BITS) as u8);
        }
        if let Some(i) = find(&self.bi[b.bi.clone()], id) {
            return b.tri_back + cost((self.bi[b.bi.start + i] >> ID_BITS) as u8);
        }
        b.tri_back + b.bi_back + self.alone(id)
    }

    /// What is known to come after it. A word can come twice, first with the cost that counts.
    pub fn next<'b>(&'b self, b: &Before) -> impl Iterator<Item = (u32, f32)> + 'b {
        let back = b.tri_back;
        let tri = self.tri[b.tri.clone()].iter().map(|e| (e & ID, cost((e >> ID_BITS) as u8)));
        tri.chain(self.bi[b.bi.clone()].iter().map(move |e| (e & ID, back + cost((e >> ID_BITS) as u8))))
    }

    /// What is nearly always meant by something that isn't a word, as `alot` and `a lot`, one pair a line.
    pub fn fixes(&self) -> impl Iterator<Item = (&'a str, &'a str)> {
        self.fixes.lines().filter_map(|l| l.split_once('\t'))
    }
}
