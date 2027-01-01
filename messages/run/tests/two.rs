//! Two whole programs with their notes on the disk, a real host and real connections. One of them is stopped and
//! started again in between, and one gets a new phone.

use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use suite_messages_run::app::App;

struct One {
    app: Option<App>,
    folder: PathBuf,
}

fn field<'a>(json: &'a str, key: &str) -> Vec<&'a str> {
    let k = format!("\"{key}\":");
    let ends = |s: &'a str| {
        if let Some(s) = s.strip_prefix('"') {
            &s[..s.find('"').unwrap()]
        } else {
            &s[..s.find([',', '}', ']']).unwrap()]
        }
    };
    json.match_indices(&k).map(|(i, _)| ends(&json[i + k.len()..])).collect()
}

impl One {
    fn call(&self, a: &[&str]) -> Result<String, String> {
        self.raw(&a.iter().map(|s| s.as_bytes()).collect::<Vec<_>>())
    }

    fn raw(&self, a: &[&[u8]]) -> Result<String, String> {
        let a: Vec<Vec<u8>> = a.iter().map(|s| s.to_vec()).collect();
        self.app.as_ref().unwrap().call(&a).map(|b| String::from_utf8_lossy(&b).into_owned())
    }

    fn until(&self, a: &[&str], what: &str) -> String {
        let end = Instant::now() + Duration::from_secs(60);
        loop {
            let s = self.call(a).unwrap();
            if s.contains(what) {
                return s;
            }
            assert!(Instant::now() < end, "waited for {what} in {s}");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    fn id(&self, kind: &str) -> String {
        let s = self.until(&["talk", "1"], &format!("\"kind\":\"{kind}\""));
        let i = field(&s, "kind").iter().rposition(|k| *k == kind).unwrap();
        field(&s, "id")[i].to_string()
    }
}

fn start(root: &std::path::Path, name: &str) -> One {
    let folder = root.join(name);
    std::fs::create_dir_all(&folder).unwrap();
    One { app: Some(App::open(&folder, [7; 32]).unwrap()), folder }
}

#[test]
fn two_people_on_one_computer() {
    let root = std::env::temp_dir().join(format!("two-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    let host = suite_host::disk::DiskHost::open(&root.join("host")).unwrap();
    std::thread::spawn(move || suite_host::server::serve(l, Arc::new(host), None));
    let (mut a, b) = (start(&root, "a"), start(&root, "b"));
    for (o, n, name) in [(&a, "0", "Ana"), (&b, "1", "Ben")] {
        let s = o.call(&["setup", n, &at, "1", name]).unwrap();
        assert!(s.contains("Share the watch-only key"), "{s}");
        (0..5).for_each(|_| drop(o.call(&["approve"]).unwrap()));
    }
    a.call(&["invite", "Ben"]).unwrap();
    let letters = field(&a.call(&["state"]).unwrap(), "letters")[0].to_string();
    b.call(&["accept", &letters, "Ana"]).unwrap();
    a.until(&["state"], "\"standing\":\"connected\",");
    b.until(&["state"], "\"standing\":\"connected\",");
    b.until(&["state"], "\"their_name\":\"Ana\"");
    let known = Instant::now() + Duration::from_secs(20);
    let none = |o: &One| field(&o.call(&["state"]).unwrap(), "words")[0].is_empty();
    while (none(&a) || none(&b)) && Instant::now() < known {
        std::thread::sleep(Duration::from_millis(50));
    }
    let wa = field(&a.call(&["state"]).unwrap(), "words")[0].to_string();
    assert_eq!((wa.split(' ').count(), &wa[..]), (4, field(&b.call(&["state"]).unwrap(), "words")[0]));

    let t = Instant::now();
    a.call(&["write", "1", "hello, Ben", "", "0", "0"]).unwrap();
    b.until(&["talk", "1"], "hello, Ben");
    let there = t.elapsed();
    a.until(&["talk", "1"], "\"state\":\"there\"");
    // Another text, and one that is taken back.
    let id = a.id("text");
    a.call(&["edit", "1", &id, "hello, Benjamin"]).unwrap();
    b.until(&["rows", "1", "0", "50", ""], "\"text\":\"hello, Benjamin\",\"before\":[{\"at\":");
    a.call(&["write", "1", "wrong person", "", "0", "0"]).unwrap();
    let id = a.id("text");
    b.until(&["rows", "1", "0", "50", ""], "wrong person");
    a.call(&["take-back", "1", &id]).unwrap();
    let s = b.until(&["rows", "1", "0", "50", ""], "They unsent a message");
    assert!(!s.contains("wrong person"));
    assert!(b.call(&["find", "BENJAMIN hello", "0"]).unwrap().contains("hello, Benjamin"));
    let version = field(&s, "version")[0].to_string();
    a.call(&["voice", "1", "sound", "1200", "abc", "", "0", "0"]).unwrap();
    let s = b.until(&["rows", "1", &version, "50", ""], "\"kind\":\"voice\"");
    assert!(!s.contains("Benjamin") && s.contains("\"wave\":\"616263\""), "{s}");
    b.until(&["rows", "1", "0", "50", ""], "\"whole\":true");
    let s = b.call(&["storage"]).unwrap();
    assert!(
        s.contains("\"files\":1,\"largest\":[{\"id\":")
            && s.contains("\"kind\":\"voice\",\"name\":\"voice.aac\",\"size\":5"),
        "{s}"
    );
    let s = a.until(&["state"], "\"last_state\":\"there\"");
    assert!(s.contains("\"last_kind\":\"voice\""), "{s}");
    b.call(&["forward", "1", &b.id("voice"), "1"]).unwrap();
    a.until(&["rows", "1", "0", "50", ""], "\"mine\":false,\"at\"");
    b.call(&["draft", "1", "I was going to", ""]).unwrap();
    println!("arrived after {there:?}, known after {:?}, with a block each second on average", t.elapsed());

    // What is attached stays with the draft, also when the program is stopped, and goes out as one message with the words.
    let say = |o: &One, a: &[&str]| o.call(a).unwrap();
    let small = "attach|1|a.jpg|12345|40|30|small".split('|').collect::<Vec<_>>();
    let one = field(&say(&a, &small), "id")[0].to_string();
    let two = field(&say(&a, &["attach", "1", "b.pdf", "1234567", "0", "0", ""]), "id")[0].to_string();
    let three = field(&say(&a, &["attach", "1", "c.txt", "123", "0", "0", ""]), "id")[0].to_string();
    say(&a, &["detach", "1", &three]);
    let folder = a.folder.clone();
    a.app.take().unwrap().stop();
    a.app = Some(App::open(&folder, [7; 32]).unwrap());
    let s = say(&a, &["state"]);
    let tray = format!(
        "\"tray\":[{{\"id\":\"{one}\",\"name\":\"a.jpg\",\"size\":5,\"x\":40,\"y\":30,\"video\":false}},\
         {{\"id\":\"{two}\",\"name\":\"b.pdf\",\"size\":7,\"video\":false}}]"
    );
    assert!(s.contains(&tray), "{s}");
    assert_eq!((&say(&a, &["small", "1", &one])[..], &say(&a, &["whole", "1", &two])[..]), ("small", "1234567"));
    let version = field(&say(&b, &["rows", "1", "0", "50", ""]), "version")[0].to_string();
    say(&a, &["send-tray", "1", &format!("{one},{two}"), "Read this today", "", "0", "0"]);
    let s = b.until(&["rows", "1", &version, "50", ""], "\"words\":\"Read this today\"");
    assert!(s.contains("\"words\":\"\",\"effect\":0,\"text\":\"a.jpg\""), "{s}");
    assert!(s.contains("\"words\":\"Read this today\",\"effect\":0,\"text\":\"b.pdf\""), "{s}");
    let s = say(&b, &["state"]);
    assert!(s.contains("\"last\":\"Read this today\"") && s.contains("\"last_kind\":\"file\""), "{s}");
    assert!(say(&b, &["find", "TODAY pdf", "0"]).contains("b.pdf: Read this today"));
    assert!(say(&a, &["state"]).contains("\"tray\":[]"));
    // It goes on to somebody else with its words, and from the program in one command.
    b.until(&["rows", "1", &version, "50", ""], "\"text\":\"b.pdf\",\"size\":7,\"gone\":0,\"whole\":true");
    let version = field(&say(&a, &["rows", "1", "0", "50", ""]), "version")[0].to_string();
    say(&b, &["forward", "1", &two, "1"]);
    a.until(&["rows", "1", &version, "50", ""], "\"words\":\"Read this today\"");
    say(&b, &["file", "1", "d.txt", "abc", "0", "0", "", "", "2", "0", "And this"]);
    a.until(&["rows", "1", &version, "50", ""], "\"words\":\"And this\",\"effect\":2,\"text\":\"d.txt\"");

    // Ana's program stops, Ben writes and sends a file, and Ana comes back.
    let folder = a.folder.clone();
    a.app.take().unwrap().stop();
    let body: Vec<u8> = (0..3_000_000u32).map(|i| (i * 7 % 251) as u8).collect();
    let mut f: Vec<Vec<u8>> = ["file", "1", "a.bin"].iter().map(|s| s.as_bytes().to_vec()).collect();
    f.push(body.clone());
    f.extend(["0", "0", "", "", "0", "0"].iter().map(|s| s.as_bytes().to_vec()));
    b.app.as_ref().unwrap().call(&f).unwrap();
    let file = b.id("file");
    b.call(&["write", "1", "are you there?", "", "2", "0"]).unwrap();
    b.until(&["talk", "1"], "\"state\":\"host\"");
    a.app = Some(App::open(&folder, [7; 32]).unwrap());
    a.until(&["talk", "1"], "are you there?");
    a.until(&["talk", "1"], "\"text\":\"a.bin\",\"size\":3000000,\"gone\":0,\"whole\":true");
    let got = a.app.as_ref().unwrap().call(&["whole", "1", &a.id("file")].map(|s| s.as_bytes().to_vec())).unwrap();
    assert!(got == body);
    // The file stays the same message in front of the words, although they were there before all of its parts were at the host.
    for one in [&a, &b] {
        assert_eq!(one.id("file"), file);
        let s = one.call(&["talk", "1"]).unwrap();
        assert!(s.find("a.bin").unwrap() < s.find("are you there?").unwrap());
    }

    let (draft, folder) = ("\"draft\":\"I was going to\"", b.folder.clone());
    let mut b = b;
    b.app.take().unwrap().stop();
    b.app = Some(App::open(&folder, [7; 32]).unwrap());
    assert!(b.call(&["state"]).unwrap().contains(draft));

    // A round against the clock goes on while the program is stopped, with the words that were found.
    a.call(&["game", "1", "10", "1"]).unwrap();
    let game = a.id("game");
    a.until(&["one", "1", &game], "\"turn\":true");
    let letters = |s: &str| field(s, "letters").first().map(|l| l.to_string());
    assert_eq!(letters(&a.call(&["one", "1", &game]).unwrap()), None);
    a.call(&["round", "1", &game]).unwrap();
    assert!(a.call(&["round", "1", &game]).is_err() && a.call(&["play", "1", &game, "01"]).is_err());
    let s = a.call(&["one", "1", &game]).unwrap();
    let word = field(&s, "words")[0].split(' ').next().unwrap().to_string();
    assert!(a.call(&["found", "1", &game, &word]).unwrap().contains("true"));
    assert!(a.call(&["found", "1", &game, "zzz"]).unwrap().contains("false"));
    let folder = a.folder.clone();
    a.app.take().unwrap().stop();
    a.app = Some(App::open(&folder, [7; 32]).unwrap());
    let again = a.call(&["one", "1", &game]).unwrap();
    assert_eq!((letters(&again), field(&again, "found")), (letters(&s), vec![&word[..]]));
    b.until(&["one", "1", &game], "\"other\":\"play\"");
    assert_eq!(letters(&b.call(&["one", "1", &game]).unwrap()), None);

    // Prove it.
    a.call(&["ask", "1", "the new number"]).unwrap();
    let q = b.id("ask");
    let s = b.call(&["prove", "1", &q, "1"]).unwrap();
    assert!(s.contains("Prove that it is you. About: \\\"the new number\\\". Code "), "{s}");
    b.call(&["approve"]).unwrap();
    a.until(&["talk", "1"], "\"proof\":\"proven\"");

    // Ana gets a new phone. The first one is lost after a book was written.
    let end = Instant::now() + Duration::from_secs(30);
    while !std::fs::read_dir(root.join("host/pieces")).is_ok_and(|d| d.count() > 0) && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(100));
    }
    std::thread::sleep(Duration::from_secs(2));
    a.app.take().unwrap().stop();
    let new = start(&root, "a2");
    new.call(&["replace", "0", &at, "1", "", "0", "0"]).unwrap();
    let s = new.call(&["approve"]);
    // The book is from the first minutes, and may be from before Ben was added.
    if let Ok(s) = s {
        (0..5).for_each(|_| drop(new.call(&["approve"]).unwrap()));
        println!("{} in the book", field(&s, "found")[0]);
        if field(&s, "found")[0] == "1" {
            new.call(&["move"]).unwrap();
            new.call(&["approve"]).unwrap();
            new.call(&["write", "1", "from the new phone", "", "0", "0"]).unwrap();
            b.until(&["talk", "1"], "from the new phone");
        }
    }
    b.app.unwrap().stop();
    new.app.unwrap().stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// Somebody with words of their own, on a host that only lets in who has its code. The other one starts with nothing but the
/// invitation. Then a phone is lost, and the words bring the contacts back.
#[test]
fn own_words_and_a_host_with_a_code() {
    let root = std::env::temp_dir().join(format!("own-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let host = suite_host::disk::DiskHost::open(&root.join("host")).unwrap();
    let door = suite_host::guard::door(&root.join("host")).unwrap();
    let code = door.way(&l.local_addr().unwrap().to_string()).letters();
    std::thread::spawn(move || suite_host::guard::serve(l, Arc::new(host), door));
    let (a, b) = (start(&root, "a"), start(&root, "b"));
    let words = |o: &One| field(&o.call(&["new-words", "some movement"]).unwrap(), "words")[0].to_string();
    let (wa, wb) = (words(&a), words(&b));
    assert!(wa != wb && wa.split(' ').count() == 12);
    a.call(&["check-words", &wa]).unwrap();
    assert!(a.call(&["check-words", "abandon abandon"]).is_err());
    for bad in ["", "hello", &code[..90], &code.replace('q', "p")] {
        assert!(a.call(&["begin", &wa, bad, "1", "Ana"]).is_err(), "{bad}");
    }
    let s = a.call(&["begin", &wa, &code, "1", "Ana"]).unwrap();
    assert!(s.contains("\"own\":true") && s.contains("\"guarded\":true") && !s.contains(&code[..40]), "{s}");
    assert_eq!(field(&a.call(&["host-code"]).unwrap(), "code")[0], code);
    a.call(&["invite", "Ben"]).unwrap();
    let letters = field(&a.call(&["state"]).unwrap(), "letters")[0].to_string();
    assert!(b.call(&["check-host", &letters]).unwrap().contains("\"invitation\":true"));
    // Ben has Drive on his phone, which gives its part of his key. The words are only typed for the proof below, and they fit it.
    let part = suite_core::part::for_messages(&suite_core::keys::seed(&wb).unwrap());
    let begin = |o: &One, part: &[u8], name: &[u8]| o.raw(&[b"begin-part", part, letters.as_bytes(), b"1", name]);
    for bad in [&part[1..], &[], &suite_core::part::for_drive(&suite_core::keys::seed(&wb).unwrap())] {
        assert!(begin(&b, bad, b"Ben").is_err());
    }
    // Without a name it asks for one, and nothing has begun.
    assert!(begin(&b, &part, b" ").unwrap().contains("\"nameless\":true"));
    assert!(b.call(&["state"]).unwrap().contains("\"ready\":false"));
    let s = begin(&b, &part, b"Ben").unwrap();
    assert!(s.contains("\"own\":true") && s.contains("\"ready\":true"), "{s}");
    assert!(b.call(&["mine", &wa]).is_err());
    b.call(&["mine", &wb]).unwrap();
    b.call(&["accept", &letters, "Ana"]).unwrap();
    a.until(&["state"], "\"standing\":\"connected\",");
    b.until(&["state"], "\"standing\":\"connected\",");
    a.call(&["write", "1", "hello, Ben", "", "0", "0"]).unwrap();
    b.until(&["talk", "1"], "hello, Ben");
    // An invitation for another host is refused before anything is sent.
    let other = suite_core::tunnel::Door::new(&mut suite_messages_run::random).way("127.0.0.1:9").letters();
    let elsewhere = format!("{} {other}", letters.split(' ').next().unwrap());
    assert!(b.call(&["accept", &elsewhere, "Eve"]).unwrap_err().contains("different server"));

    // Proving takes the words, and only the right ones. The key it is checked with comes with the first message.
    b.call(&["write", "1", "hello, Ana", "", "0", "0"]).unwrap();
    a.until(&["talk", "1"], "hello, Ana");
    a.call(&["ask", "1", "the new number"]).unwrap();
    let q = b.id("ask");
    b.call(&["prove", "1", &q, "1"]).unwrap();
    assert!(b.call(&["approve"]).is_err());
    assert!(b.call(&["approve", &wa]).unwrap_err().contains("different key"));
    b.call(&["approve", &wb]).unwrap();
    a.until(&["talk", "1"], "\"proof\":\"proven\"");

    // The words aren't in the notes, which would show here since both folders have a key that the test knows.
    let keep = suite_messages_run::keep::Folder::open(&root.join("b"), [7; 32]).unwrap();
    let seed = suite_core::keys::seed(&wb).unwrap();
    for (name, note) in keep.all().unwrap() {
        for mark in [wb.as_bytes(), &seed[..32], &seed[32..]] {
            assert!(!note.windows(mark.len()).any(|w| w == mark), "{name}");
        }
    }

    // The same words on another phone don't begin again, since its empty address book could take the place of the real one.
    let late = start(&root, "late");
    let s = late.call(&["begin", &wb, &code, "1", "Ben"]).unwrap();
    assert!(s.contains("\"before\":true"), "{s}");
    assert!(late.call(&["state"]).unwrap().contains("\"ready\":false"));
    let s = begin(&late, &part, b"Ben").unwrap();
    assert!(s.contains("\"before\":true"), "{s}");
    assert!(late.call(&["state"]).unwrap().contains("\"ready\":false"));
    late.app.unwrap().stop();

    // The address book with Ben in it is stored within six minutes at this pace, so this part only runs with LONG=1.
    if std::env::var_os("LONG").is_none() {
        assert!(start(&root, "none")
            .call(&["back", &wb, &code, "1", "", "0"])
            .is_ok_and(|s| s.contains("\"contacts\":")));
        [a, b].into_iter().for_each(|o| o.app.unwrap().stop());
        std::fs::remove_dir_all(&root).unwrap();
        return;
    }
    let end = Instant::now() + Duration::from_secs(900);
    while a.call(&["state"]).unwrap().contains("\"kept_at\":") {
        assert!(Instant::now() < end);
        std::thread::sleep(Duration::from_secs(1));
    }
    a.app.unwrap().stop();
    // Twice, so that the second one has to find the newer of two rows of books.
    let new = start(&root, "a2");
    let s = new.call(&["back", &wa, &code, "1", "", "0"]).unwrap();
    assert!(s.contains("\"contacts\":1"), "{s}");
    while new.call(&["state"]).unwrap().contains("\"kept_at\":") {
        assert!(Instant::now() < end);
        std::thread::sleep(Duration::from_secs(1));
    }
    new.app.unwrap().stop();
    let new = start(&root, "a3");
    let s = new.call(&["back", &wa, &code, "1", "", "0"]).unwrap();
    assert!(s.contains("\"contacts\":1"), "{s}");
    assert_eq!(field(&new.call(&["state"]).unwrap(), "generation")[0], "2");
    new.call(&["write", "1", "from the new phone", "", "0", "0"]).unwrap();
    b.until(&["talk", "1"], "from the new phone");
    b.app.unwrap().stop();
    new.app.unwrap().stop();
    std::fs::remove_dir_all(&root).unwrap();
}

/// Notes to oneself, with a host that isn't there. They are kept through a restart, and nobody else is ever in them.
#[test]
fn notes_to_oneself_without_a_host() {
    let root = std::env::temp_dir().join(format!("self-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    // Nobody listens there any more.
    let at = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().to_string();
    let mut a = start(&root, "a");
    a.call(&["setup", "0", &at, "1", "Ana"]).unwrap();
    (0..5).for_each(|_| drop(a.call(&["approve"]).unwrap()));
    let say = |o: &One, a: &[&str]| o.call(a).unwrap();
    assert!(say(&a, &["state"]).contains("\"contacts\":[]"));
    let n = field(&say(&a, &["self"]), "n")[0].to_string();
    assert_eq!((&n[..], field(&say(&a, &["self"]), "n")[0]), ("2147483647", "2147483647"));
    let s = say(&a, &["state"]);
    assert!(s.contains("\"standing\":\"self\",\"begun\":false"), "{s}");

    let milk = field(&say(&a, &["write", &n, "buy milk", "", "3", "0"]), "id")[0].to_string();
    let plan = say(&a, &["file", &n, "plan.pdf", "12345", "0", "0", "", &milk, "0", "0", "the plan"]);
    let plan = field(&plan, "id")[0].to_string();
    say(&a, &["voice", &n, "sound", "1200", "abc", "", "0", "0"]);
    say(&a, &["react", &n, &milk, "x"]);
    say(&a, &["edit", &n, &milk, "buy bread"]);
    let picture = field(&say(&a, &["attach", &n, "a.jpg", "123", "40", "30", "small"]), "id")[0].to_string();
    say(&a, &["send-tray", &n, &picture, "a photo", "", "0", "0"]);
    // It goes on to nobody else but them.
    say(&a, &["forward", &n, &plan, &n]);
    assert!(a.call(&["take-back", &n, &milk]).is_err() && a.call(&["game", &n, "1", "1"]).is_err());
    assert!(a.call(&["ask", &n, "who"]).is_err() && a.call(&["rename", &n, "Ben"]).is_err());

    let folder = a.folder.clone();
    a.app.take().unwrap().stop();
    a.app = Some(App::open(&folder, [7; 32]).unwrap());
    let s = say(&a, &["state"]);
    assert!(s.contains("\"begun\":true") && s.contains("\"unread\":0"), "{s}");
    let s = say(&a, &["rows", &n, "0", "50", ""]);
    assert_eq!(field(&s, "kind"), ["text", "file", "voice", "file", "file"], "{s}");
    assert!(field(&s, "whole").iter().all(|w| *w == "true") && field(&s, "mine").iter().all(|m| *m == "true"));
    assert!(s.contains("\"text\":\"buy bread\",\"before\":[{\"at\":") && s.contains("\"words\":\"the plan\""), "{s}");
    // It can be changed at any time, and it was never sent, so there is nothing to unsend.
    assert!(field(&s, "back_until").iter().all(|t| *t == "0"), "{s}");
    assert!(field(&s, "until").iter().all(|t| t.parse::<u64>().unwrap() > 1 << 40), "{s}");
    assert_eq!(say(&a, &["whole", &n, &plan]), "12345");
    assert!(say(&a, &["find", "BREAD", "0"]).contains("buy bread"));
    assert!(say(&a, &["storage"]).contains("\"files\":4"));

    // The program ends what disappears by itself, also while no host answers.
    say(&a, &["write", &n, "for a second", "", "0", "1"]);
    let end = Instant::now() + Duration::from_secs(40);
    while say(&a, &["rows", &n, "0", "50", ""]).contains("for a second") {
        assert!(Instant::now() < end);
        std::thread::sleep(Duration::from_millis(50));
    }
    say(&a, &["remove", &n]);
    assert!(say(&a, &["state"]).contains("\"contacts\":[]"));
    a.app.take().unwrap().stop();
    std::fs::remove_dir_all(&root).unwrap();
}
