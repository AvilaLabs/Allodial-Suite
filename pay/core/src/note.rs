//! How the notes are written: every kind of thing knows how to write itself and how to read itself back.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use suite_core::wire::{Reader, Writer};

pub(crate) trait Note: Sized {
    fn put(&self, w: &mut Writer);
    fn get(r: &mut Reader) -> Option<Self>;

    fn to_bytes(&self) -> Vec<u8> {
        let mut w = Writer::default();
        self.put(&mut w);
        w.0
    }

    /// All of it, and nothing after it.
    fn from_bytes(b: &[u8]) -> Option<Self> {
        let mut r = Reader(b);
        Self::get(&mut r).filter(|_| r.is_empty())
    }
}

impl Note for u64 {
    fn put(&self, w: &mut Writer) {
        w.num(*self);
    }
    fn get(r: &mut Reader) -> Option<u64> {
        r.num()
    }
}

impl Note for u32 {
    fn put(&self, w: &mut Writer) {
        w.num((*self).into());
    }
    fn get(r: &mut Reader) -> Option<u32> {
        r.num()?.try_into().ok()
    }
}

impl Note for u8 {
    fn put(&self, w: &mut Writer) {
        w.byte(*self);
    }
    fn get(r: &mut Reader) -> Option<u8> {
        r.byte()
    }
}

impl Note for bool {
    fn put(&self, w: &mut Writer) {
        w.byte((*self).into());
    }
    fn get(r: &mut Reader) -> Option<bool> {
        r.byte().filter(|b| *b < 2).map(|b| b == 1)
    }
}

impl<const N: usize> Note for [u8; N] {
    fn put(&self, w: &mut Writer) {
        w.raw(self);
    }
    fn get(r: &mut Reader) -> Option<[u8; N]> {
        r.array()
    }
}

impl Note for [u32; 2] {
    fn put(&self, w: &mut Writer) {
        self.iter().for_each(|n| n.put(w));
    }
    fn get(r: &mut Reader) -> Option<[u32; 2]> {
        Some([u32::get(r)?, u32::get(r)?])
    }
}

impl Note for String {
    fn put(&self, w: &mut Writer) {
        w.bytes(self.as_bytes());
    }
    fn get(r: &mut Reader) -> Option<String> {
        String::from_utf8(r.bytes()?.to_vec()).ok()
    }
}

impl<T: Note> Note for Option<T> {
    fn put(&self, w: &mut Writer) {
        self.is_some().put(w);
        self.iter().for_each(|v| v.put(w));
    }
    fn get(r: &mut Reader) -> Option<Option<T>> {
        Some(if bool::get(r)? { Some(T::get(r)?) } else { None })
    }
}

impl<A: Note, B: Note> Note for (A, B) {
    fn put(&self, w: &mut Writer) {
        self.0.put(w);
        self.1.put(w);
    }
    fn get(r: &mut Reader) -> Option<(A, B)> {
        Some((A::get(r)?, B::get(r)?))
    }
}

impl<A: Note, B: Note, C: Note> Note for (A, B, C) {
    fn put(&self, w: &mut Writer) {
        self.0.put(w);
        self.1.put(w);
        self.2.put(w);
    }
    fn get(r: &mut Reader) -> Option<(A, B, C)> {
        Some((A::get(r)?, B::get(r)?, C::get(r)?))
    }
}

macro_rules! rows {
    ($kind:ident, $($bound:tt)*) => {
        impl<T: Note $($bound)*> Note for $kind<T> {
            fn put(&self, w: &mut Writer) {
                w.num(self.len() as u64);
                self.iter().for_each(|v| v.put(w));
            }
            fn get(r: &mut Reader) -> Option<$kind<T>> {
                let n = r.num()?;
                (0..n).map(|_| T::get(r)).collect()
            }
        }
    };
}
rows!(Vec,);
rows!(VecDeque,);
rows!(BTreeSet, + Ord);

impl<K: Note + Ord, V: Note> Note for BTreeMap<K, V> {
    fn put(&self, w: &mut Writer) {
        w.num(self.len() as u64);
        for (k, v) in self {
            k.put(w);
            v.put(w);
        }
    }
    fn get(r: &mut Reader) -> Option<BTreeMap<K, V>> {
        let n = r.num()?;
        (0..n).map(|_| Some((K::get(r)?, V::get(r)?))).collect()
    }
}

/// Writes the named parts of a thing one after another.
macro_rules! note {
    ($kind:ty { $($part:ident),* $(,)? }) => {
        impl $crate::note::Note for $kind {
            fn put(&self, w: &mut suite_core::wire::Writer) {
                $($crate::note::Note::put(&self.$part, w);)*
            }
            fn get(r: &mut suite_core::wire::Reader) -> Option<Self> {
                Some(Self { $($part: $crate::note::Note::get(r)?),* })
            }
        }
    };
}
pub(crate) use note;
