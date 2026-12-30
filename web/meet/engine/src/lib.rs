//! The keys of a meeting as a browser runs them. What each does is in `suite_core::meet`. The page asks with a number and some bytes.

#![cfg(target_arch = "wasm32")]

use std::cell::RefCell;
use suite_core::crypto::Key;
use suite_core::meet::{Change, Lead, Link, Meeting};
use suite_core::wire::Reader;

#[link(wasm_import_module = "page")]
extern "C" {
    fn random(to: *mut u8, len: usize);
}

fn drawn<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    unsafe { random(b.as_mut_ptr(), N) };
    b
}

thread_local! {
    static MEETING: RefCell<Option<Meeting>> = const { RefCell::new(None) };
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(vec![]) };
}

fn changed(c: Change) -> Vec<u8> {
    let mut b = vec![c.came.len() as u8];
    b.extend(c.came);
    b.push(c.went.len() as u8);
    b.extend(c.went);
    c.gives.iter().for_each(|(seat, give)| b.extend([&[*seat, give.len() as u8][..], give].concat()));
    b
}

fn begin(r: &mut Reader) -> Option<Vec<u8>> {
    let link = Link::read(r.raw(33)?)?;
    let lead = r.array::<32>().and_then(|b| Lead::read(&b));
    let word = lead.as_ref().map(Lead::word);
    let m = (0..8).find_map(|_| Meeting::new(link, lead.clone(), &drawn()))?;
    let mut out = [&m.point[..], &link.room()].concat();
    out.extend(word.filter(|_| m.leads()).iter().flatten());
    MEETING.with(|all| *all.borrow_mut() = Some(m));
    Some(out)
}

fn ask(what: u32, r: &mut Reader) -> Option<Vec<u8>> {
    if what == 0 {
        return begin(r);
    }
    MEETING.with(|all| {
        let mut all = all.borrow_mut();
        let m = all.as_mut()?;
        let yes = |yes: bool| yes.then(Vec::new);
        match what {
            1 => Some(m.knock(std::str::from_utf8(r.0).ok()?, drawn())),
            2 => m.heard(r.0).map(|(point, name)| [&point[..], name.as_bytes()].concat()),
            3 => {
                let now = u64::from_be_bytes(r.array()?);
                let mut seats = vec![];
                while !r.is_empty() {
                    seats.push((r.byte()?, r.array()?));
                }
                m.write_list(now, &seats, &drawn())
            }
            4 => {
                let c = m.take_list(r.0, &drawn());
                // Somebody who is out hears it here.
                c.map(changed).or_else(|| (m.seat().is_none() && m.list() > 0).then(Vec::new))
            }
            5 => m.came(r.byte()?, r.byte()?, r.array()?, &drawn()).map(changed),
            6 => m.left(r.byte()?, &drawn()).map(changed),
            7 => {
                m.switch();
                Some(vec![])
            }
            8 => yes(m.take_give(r.byte()?, r.0)),
            9 => m.hand_over(r.byte()?),
            10 => {
                let is = m.take_over(r.byte()?, r.0);
                is.then(|| m.word().map_or(vec![], Vec::from))
            }
            11 => m.seal(r.byte()?, r.byte()?, r.0),
            12 => m.open(r.byte()?, r.byte()?, r.byte()?, r.0),
            13 => m.beat(&drawn::<32>() as &Key),
            14 => m.take_beat(r.0).then(|| vec![m.behind as u8]),
            15 => Some(m.people().flat_map(|(seat, point)| [&[seat][..], &point].concat()).collect()),
            16 => {
                let least = u64::from_be_bytes(r.array()?);
                Some(m.go_on(r.0, least)?.iter().flat_map(|(seat, point)| [&[*seat][..], point].concat()).collect())
            }
            17 => Some(m.give_again(r.byte()?).iter().flat_map(|g| [&[g.len() as u8][..], g].concat()).collect()),
            18 => Some(m.list().to_be_bytes().to_vec()),
            _ => None,
        }
    })
}

/// Room for what the next call brings.
#[no_mangle]
pub extern "C" fn room(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// 1 if it was done. What came of it is at `out`.
///
/// # Safety
/// `at` has to come from `room` with the same length.
#[no_mangle]
pub unsafe extern "C" fn call(what: u32, at: *mut u8, len: usize) -> u32 {
    let input = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, len)) };
    let r = ask(what, &mut Reader(&input));
    let is = r.is_some();
    OUT.with(|o| *o.borrow_mut() = r.unwrap_or_default());
    is as u32
}

#[no_mangle]
pub extern "C" fn out() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn out_len() -> usize {
    OUT.with(|o| o.borrow().len())
}
