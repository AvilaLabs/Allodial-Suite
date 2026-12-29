//! This program must not be able to touch real coins. Every way in is tried with something from the real network and from the public networks for tests.

mod common;
use suite_pay::address::{parse, show};
use suite_pay::chain::{Chain, Header};
use suite_pay::net::NET;
use suite_pay::peer;

#[test]
fn refuses_the_real_network() {
    // Addresses, of every kind and of every network but the one.
    for a in [
        "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr",
        "BC1P5CYXNUXMEUWUVKWFEM96LQZSZD02N6XDCJRS20CAC6YQJJWUDPXQKEDRCR",
        "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
        "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa",
        "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy",
        "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c",
        "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn",
        "bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4?amount=1",
    ] {
        assert!(parse(a).is_err(), "{a}");
    }
    assert!(show(&common::Person::new("Ana", 0, &common::World::new()).keys.pop_first().unwrap()).starts_with("bcrt1p"));

    // The second block of the real chain, and with it everything after it. Its first block isn't known, so there is nothing to follow.
    let mut h = [0; 80];
    let real = "010000006fe28c0ab6f1b372c1a6a246ae63f74f931e8365e15a089c68d6190000000000982051fd1e4ba744bbbe680e1fee14677ba1a3c3540bf7b1\
                cdb606e857233e0e61bc6649ffff001d01e36299";
    for (i, b) in h.iter_mut().enumerate() {
        *b = u8::from_str_radix(&real[2 * i..2 * i + 2], 16).unwrap();
    }
    let shown: String = Header(h).id().iter().rev().map(|b| format!("{b:02x}")).collect();
    assert_eq!(shown, "00000000839a8e6886ab5951d76f411475428afc90947ee320161bbf18eb6048");
    assert!(Chain::default().add(Header(h), 2_000_000_000).is_err());

    // How messages begin on the real network and on the public ones for tests.
    for m in [[0xf9, 0xbe, 0xb4, 0xd9], [0x0b, 0x11, 0x09, 0x07], [0x1c, 0x16, 0x3f, 0x28], [0x0a, 0x03, 0xcf, 0x40]] {
        assert_eq!(peer::next(&mut m.to_vec()), Err(peer::Bad::Network));
    }

    // What the network is made of.
    assert_eq!((NET.prefix, NET.coin, NET.magic, NET.start.0), ("bcrt", 1, [0xfa, 0xbf, 0xb5, 0xda], 0));
}

/// Nothing in the sources knows how the real network begins its messages, its addresses or its chain.
#[test]
fn there_is_nothing_to_switch_on() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let (mut todo, mut files) = (vec![root.to_path_buf()], 0);
    while let Some(d) = todo.pop() {
        for e in std::fs::read_dir(d).unwrap() {
            let p = e.unwrap().path();
            if p.is_dir() && !p.ends_with("tests") {
                todo.push(p);
            } else if p.extension().is_some_and(|x| x == "rs") {
                // The tests of a module are at its end, and they have official examples with addresses in them.
                let s = std::fs::read_to_string(&p).unwrap();
                let s = s.split("#[cfg(test)]\nmod tests").next().unwrap().to_lowercase().replace([' ', '_'], "");
                for bad in [
                    "0xf9,0xbe,0xb4,0xd9",
                    "f9beb4d9",
                    "d9b4bef9",
                    "\"bc\"",
                    "\"tb\"",
                    "bc1",
                    "8333",
                    "18332",
                    "mainnet",
                ] {
                    assert!(!s.contains(bad), "{bad} in {}", p.display());
                }
                files += 1;
            }
        }
    }
    assert!(files > 12);
}
