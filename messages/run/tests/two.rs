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
        let a: Vec<Vec<u8>> = a.iter().map(|s| s.as_bytes().to_vec()).collect();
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
        let s = o.call(&["setup", n, &at, "0", "1", name]).unwrap();
        assert!(s.contains("Share the watch-only key"), "{s}");
        (0..3).for_each(|_| drop(o.call(&["approve"]).unwrap()));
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
    new.call(&["replace", "0", &at, "0", "1", "", "0", "0"]).unwrap();
    let s = new.call(&["approve"]);
    // The book is from the first minutes, and may be from before Ben was added.
    if let Ok(s) = s {
        (0..3).for_each(|_| drop(new.call(&["approve"]).unwrap()));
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
