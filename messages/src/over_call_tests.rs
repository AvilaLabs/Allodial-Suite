//! A move that comes over a call beside its copy in the conversation. docs/CALLS.md, section 10.

use super::*;
use crate::games::{Begins, FOUR};

/// Two who play, and the first has just moved. The move as it goes over the call, with its filling.
fn moved() -> (One, One, u32, u32, Id, Vec<u8>) {
    let h = host();
    let (mut a, mut b) = (One::new(1, &h), One::new(2, &h));
    let (n, k) = meet(&mut a, &mut b);
    turns(&mut [&mut a, &mut b], 20);
    let game = a.with(|p, now, r| p.start_game(n, FOUR, Begins::Sender, now, r)).unwrap();
    turns(&mut [&mut a, &mut b], 5);
    a.with(|p, _, _| p.moves_for_call());
    a.with(|p, now, _| p.play(n, game, &[3], now)).unwrap();
    let mut over = a.with(|p, _, _| p.moves_for_call());
    let (to, mut bytes) = over.pop().unwrap();
    assert_eq!((to, over.len()), (n, 0));
    bytes.resize(299, 0);
    (a, b, n, k, game, bytes)
}

fn board(o: &One, n: u32, game: &Id) -> (usize, bool, u32) {
    let p = o.phone.lock().unwrap();
    let c = p.contact(n).unwrap();
    let play = c.entry(game).unwrap().play.as_ref().unwrap();
    (play.order.len(), play.apart || play.bad, c.unread)
}

#[test]
fn a_move_is_there_once_whichever_way_it_comes() {
    let (mut a, mut b, n, k, game, over) = moved();
    let before = board(&b, k, &game);
    let count = b.phone.lock().unwrap().contact(k).unwrap().sent_no;
    b.with(|p, now, r| p.move_over_call(k, &over, now, r));
    assert_eq!(board(&b, k, &game), (before.0 + 1, false, before.2 + 1));
    // Twice over the call is once, and the conversation has counted nothing.
    b.with(|p, now, r| p.move_over_call(k, &over, now, r));
    assert_eq!(board(&b, k, &game), (before.0 + 1, false, before.2 + 1));
    assert_eq!(b.phone.lock().unwrap().contact(k).unwrap().sent_no, count);
    // It is written down, so it is there after a new start.
    assert_eq!(board(&b.stolen(9), k, &game).0, before.0 + 1);
    turns(&mut [&mut a, &mut b], 10);
    assert_eq!(board(&b, k, &game), (before.0 + 1, false, before.2 + 1));
    assert!(!board(&a, n, &game).1);
}

#[test]
fn a_move_that_came_the_slow_way_first_changes_nothing() {
    let (mut a, mut b, _, k, game, over) = moved();
    turns(&mut [&mut a, &mut b], 10);
    let after = board(&b, k, &game);
    b.with(|p, now, r| p.move_over_call(k, &over, now, r));
    assert_eq!(board(&b, k, &game), after);
}

/// A changed program sends one move over the call and another with the same number through the conversation. The one that came first
/// stays on this board. The game is ended on neither side, as the rows can't be told apart before somebody has a new phone.
#[test]
fn of_two_copies_that_differ_the_first_stays() {
    for call_first in [true, false] {
        let (mut a, mut b, _, k, game, over) = moved();
        let mut other = over.clone();
        // The last byte of the move itself, before the filling.
        let end = other.iter().rposition(|x| *x != 0).unwrap();
        other[end] ^= 1;
        let row =
            |o: &One| o.phone.lock().unwrap().contact(k).unwrap().entry(&game).unwrap().play.clone().unwrap().all();
        if call_first {
            b.with(|p, now, r| p.move_over_call(k, &other, now, r));
        } else {
            turns(&mut [&mut a, &mut b], 10);
        }
        let first = row(&b);
        if call_first {
            turns(&mut [&mut a, &mut b], 20);
        } else {
            b.with(|p, now, r| p.move_over_call(k, &other, now, r));
        }
        assert!(row(&b) == first, "{call_first}");
    }
}

/// Nothing that isn't a move of a game that is known here, with nothing missing before it, does anything.
#[test]
fn what_cannot_be_taken_is_left_alone() {
    let (_, mut b, _, k, game, over) = moved();
    let before = board(&b, k, &game);
    let mut unknown = over.clone();
    unknown[0] ^= 1;
    let mut later = over.clone();
    later[16] = 9;
    let mut filled = over.clone();
    filled[298] = 1;
    for bad in [vec![], vec![0; 299], unknown, later, filled, over[..20].to_vec()] {
        b.with(|p, now, r| p.move_over_call(k, &bad, now, r));
        assert_eq!(board(&b, k, &game), before);
    }
}
