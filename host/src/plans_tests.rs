//! Plans at a host, with a stand-in for the shop.

use super::*;
use std::collections::HashMap;

/// A shop that says yes to every code once, and yes again to whoever used it.
fn shop() -> std::net::SocketAddr {
    use std::io::{BufRead, BufReader, Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap();
    let mut used = HashMap::new();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = BufReader::new(s.unwrap());
            let (mut first, mut head, mut long) = (String::new(), String::new(), 0);
            s.read_line(&mut first).unwrap();
            while head != "\r\n" {
                head.clear();
                s.read_line(&mut head).unwrap();
                if let Some(n) = head.strip_prefix("Content-Length: ") {
                    long = n.trim().parse().unwrap();
                }
            }
            let mut body = vec![0; long];
            s.read_exact(&mut body).unwrap();
            let body = String::from_utf8(body).unwrap();
            let (status, answer) = if first.starts_with("GET /list?as=bytes&in_use=") {
                (200, format!("list {}", first.split(['=', ' ']).nth(3).unwrap()))
            } else {
                let part = |k: &str| {
                    body.split_once(&format!("\"{k}\": \"")).unwrap().1.split('"').next().unwrap().to_string()
                };
                let code = suite_core::letters::from_letters("pay", &part("code")).unwrap();
                let whose = part("ref");
                match used.entry(part("code")).or_insert(whose.clone()) {
                    w if *w != whose => (409, "{\"error\": \"This code was used already.\"}".to_string()),
                    _ if code[0] == 0 => (200, "{\"months\": 0, \"days\": 3}".into()),
                    _ => (200, format!("{{\"months\": {}}}", code[0])),
                }
            };
            let n = answer.len();
            write!(s.get_mut(), "HTTP/1.0 {status} So\r\nContent-Length: {n}\r\n\r\n{answer}").unwrap();
        }
    });
    at
}

const WHICH: Name = [77; 32];

fn code(months: u8, n: u8) -> Code {
    let mut c = [n; 52];
    c[0] = months;
    c
}

/// As if so many days had gone by.
fn days_later(p: &Places, days: u64) {
    for p in lock(&p.0.open).places.values() {
        p.change(|a| {
            let paid = a.paid.as_mut().unwrap();
            paid.until -= days * DAY;
            paid.from = paid.from.map(|f| f - days * DAY);
            Ok(())
        })
        .unwrap();
    }
}

#[test]
fn months_are_those_of_the_calendar() {
    let day = |y: u64, m: u64, d: u64| {
        let (y, m) = if m < 3 { (y - 1, m + 9) } else { (y, m - 3) };
        (y * 365 + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d - 1 - 719_468) * DAY + 4321
    };
    assert_eq!(day(1970, 1, 1), 4321);
    assert_eq!(day(2026, 12, 30) / DAY, 20_817);
    assert_eq!(later(day(2026, 12, 30), 12), day(2027, 12, 30));
    assert_eq!(later(day(2026, 11, 30), 3), day(2027, 2, 28));
    assert_eq!(later(day(2027, 11, 30), 3), day(2028, 2, 29));
    assert_eq!(later(day(2028, 2, 29), 12), day(2029, 2, 28));
    assert_eq!(later(day(2027, 1, 31), 3), day(2027, 4, 30));
    assert_eq!(later(day(2027, 7, 31), 0), day(2027, 7, 31));
}

#[test]
fn a_plan_from_the_first_day_to_the_last() {
    let root = PathBuf::from(format!("/dev/shm/allodial-plans-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    let shop = shop();
    let plans = format!("till http://{shop}\nword abc\npage https://pay.example.org/\ngb 200\nplaces 2\n");
    fs::write(root.join("plans"), plans).unwrap();
    let h = Places::open(&root, WHICH).unwrap();
    let of = |h: &Places, k: u8| h.place(&WHICH, &[k; 32]).unwrap().unwrap();
    let (a, b, c) = (of(&h, 1), of(&h, 2), of(&h, 3));

    // Everybody can see where plans are, and nobody has a place yet.
    let s = a.plans().unwrap();
    assert_eq!(
        (s.page.as_str(), s.room, s.bought, &s.list[..]),
        ("https://pay.example.org", 200_000_000_000, 0, &b"list 0"[..])
    );
    assert!(matches!(a.how(), Err(Fail::Stranger(_))));

    // The first days open the place, and the year counts from the beginning.
    let begun = now().unwrap();
    let p = a.redeem(&code(0, 1)).unwrap().plan.unwrap();
    assert!(p.starting && p.until - begun <= 3 * DAY + 5 && a.how().unwrap().limit == Some(200_000_000_000));
    assert_eq!(a.put_piece([9; 32], &[1; 100]), Ok(Put::Stored));
    let p = a.redeem(&code(12, 2)).unwrap().plan.unwrap();
    assert!(!p.starting && p.until >= later(begun, 12) && p.until <= later(begun + 5, 12));
    assert_eq!(a.plans().unwrap().bought, 1);
    // The same code again changes nothing, and somebody else can't use it.
    assert_eq!(a.redeem(&code(12, 2)).unwrap().plan.unwrap(), p);
    assert!(matches!(b.redeem(&code(12, 2)), Err(Fail::Closed(_))));

    // Three months more, and then it is too far ahead. The code for that isn't used up.
    let q = a.redeem(&code(3, 3)).unwrap().plan.unwrap();
    assert_eq!(q.until, later(p.until, 3));
    assert!(matches!(a.redeem(&code(3, 4)), Err(Fail::Host(_))));
    b.redeem(&code(3, 4)).unwrap();
    // There are two places, and they are taken.
    assert!(matches!(c.redeem(&code(3, 5)), Err(Fail::Host(m)) if m.contains("no place left")));
    assert_eq!(h.many(), 2);

    // It is all still there after a new start.
    drop((a, b, c, h));
    let h = Places::open(&root, WHICH).unwrap();
    let (a, b) = (of(&h, 1), of(&h, 2));
    assert_eq!(a.how().unwrap().plan.unwrap(), q);

    // Ten days after the end of the shorter one everything still works. After that it can only be read.
    let end = (b.how().unwrap().plan.unwrap().until - now().unwrap()) / DAY + 1;
    days_later(&h, end + 10);
    assert_eq!(b.put_piece([8; 32], &[2; 100]), Ok(Put::Stored));
    days_later(&h, 5);
    assert!(matches!(b.put_piece([7; 32], &[2; 100]), Err(Fail::Closed(_))));
    assert_eq!(b.get_piece([8; 32]).unwrap().unwrap(), [2; 100]);
    // Somebody who comes now gets three months from today.
    let p = b.redeem(&code(3, 6)).unwrap().plan.unwrap();
    assert!(p.until >= later(now().unwrap() - 5, 3) && b.put_piece([7; 32], &[2; 100]).is_ok());

    // A thousand gigabytes in a month, and then it goes on slowly until the next one begins.
    let place = lock(&h.0.open).ids[&sha256(&[2; 32])].clone();
    let t = now().unwrap();
    assert_eq!((place.downloads(TRAFFIC - 1000, t), b.how().unwrap().slow), (None, None));
    let next = place.downloads(2000, t).unwrap();
    assert!(next > t && next <= t + 31 * DAY && next.is_multiple_of(DAY) && month_of(next) == month_of(t) + 1);
    assert_eq!(b.how().unwrap().slow, Some(next));
    let start = std::time::Instant::now();
    assert_eq!(b.get_piece([7; 32]).unwrap().unwrap().len(), 100);
    assert!(place.slowly(SLOW / 10).is_ok() && start.elapsed().as_millis() >= 100);
    *lock(&place.traffic) = None; // the program was started again
    assert!(place.downloads(0, t).is_some() && place.downloads(0, next).is_none());

    let s = state(&h.0.root).unwrap();
    assert_eq!((s.places.iter().sum::<usize>(), s.places[0], s.unread, s.copied), (h.many(), 0, 0, None));
    fs::write(h.0.root.join("copy"), [1; 32]).unwrap();
    assert_eq!(state(&h.0.root).unwrap().copied, Some(0));
    assert!(h.tree(&[1; 32], "").is_ok() && state(&h.0.root).unwrap().copied.unwrap() > 0);

    // In the end the place goes, but only after it was over on seven days.
    days_later(&h, 92 + 104);
    for _ in 0..6 {
        assert_eq!(h.tidy(), Ok(0));
    }
    assert!(b.get_piece([7; 32]).unwrap().is_some());
    assert_eq!((h.tidy(), h.many()), (Ok(1), 1));
    assert!(matches!(b.how(), Err(Fail::Stranger(_))));
    assert_eq!(fs::read_dir(root.join("places")).unwrap().count(), 1);
    // The next secret is a new one, also for somebody who comes back.
    assert_eq!(b.plans().unwrap().bought, 2);
    b.redeem(&code(12, 7)).unwrap();
    assert_eq!(b.plans().unwrap().bought, 3);
    assert_eq!(a.get_piece([9; 32]).unwrap().unwrap(), [1; 100]);
    fs::remove_dir_all(&root).unwrap();
}

/// A place that came with a word has no end, and no code changes that.
#[test]
fn a_place_without_an_end_stays_one() {
    let root = PathBuf::from(format!("/dev/shm/allodial-plans-word-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    let shop = shop();
    fs::write(root.join("plans"), format!("till http://{shop}\nword abc\npage x\ngb 200\nplaces 2\n")).unwrap();
    let h = Places::open(&root, WHICH).unwrap();
    let a = h.place(&WHICH, &[1; 32]).unwrap().unwrap();
    a.let_in(&new_word(&root, None).unwrap()).unwrap();
    assert!(matches!(a.redeem(&code(3, 1)), Err(Fail::Host(_))));
    assert!(a.how().unwrap().plan.is_none());
    assert_eq!(h.tidy(), Ok(0));
    drop((a, h));
    // The shop is never somewhere else, since nothing protects that connection.
    fs::write(root.join("plans"), "till http://192.0.2.1:7600\nword abc\npage x\ngb 200\nplaces 2\n").unwrap();
    assert!(Places::open(&root, WHICH).is_err());
    fs::remove_dir_all(&root).unwrap();
}
