//! Three whole programs and a real host: a group is made, two are invited, they write and vote, one is removed and one leaves.

use std::net::TcpListener;
use std::sync::Arc;
use std::time::{Duration, Instant};
use suite_messages_run::app::App;

fn field<'a>(json: &'a str, key: &str) -> Vec<&'a str> {
    let k = format!("\"{key}\":");
    let ends = |s: &'a str| match s.strip_prefix('"') {
        Some(s) => &s[..s.find('"').unwrap()],
        None => &s[..s.find([',', '}', ']']).unwrap()],
    };
    json.match_indices(&k).map(|(i, _)| ends(&json[i + k.len()..])).collect()
}

struct One(App);

impl One {
    fn call(&self, a: &[&str]) -> String {
        let args: Vec<Vec<u8>> = a.iter().map(|s| s.as_bytes().to_vec()).collect();
        let r = self.0.call(&args).unwrap_or_else(|e| panic!("{a:?}: {e}"));
        String::from_utf8_lossy(&r).into_owned()
    }

    fn until(&self, a: &[&str], good: impl Fn(&str) -> bool) -> String {
        let end = Instant::now() + Duration::from_secs(90);
        loop {
            let s = self.call(a);
            if good(&s) {
                return s;
            }
            assert!(Instant::now() < end, "{a:?} stayed at {s}");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    /// The id of the last entry of a kind.
    fn id(&self, n: &str, kind: &str) -> String {
        let what = format!("\"kind\":\"{kind}\"");
        let s = self.until(&["talk", n], |s| s.contains(&what));
        let one = s.split("{\"id\":\"").skip(1).filter(|e| e.contains(&what)).last().unwrap();
        one[..32].to_string()
    }

    /// The id of a member of a group, by name.
    fn member(&self, group: &str, name: &str) -> String {
        let s = self.call(&["group-page", group]);
        let at = s.find(&format!("\"name\":\"{name}\"")).unwrap();
        field(&s[..at], "id").last().unwrap().to_string()
    }
}

#[test]
fn three_people_in_a_group() {
    let root = std::env::temp_dir().join(format!("groups-app-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    let host = suite_host::disk::DiskHost::open(&root.join("host")).unwrap();
    std::thread::spawn(move || suite_host::server::serve(l, Arc::new(host), None));
    let [a, b, c] = [("0", "Ana"), ("1", "Ben"), ("2", "Cara")].map(|(n, name)| {
        std::fs::create_dir_all(root.join(name)).unwrap();
        let o = One(App::open(&root.join(name), [7; 32]).unwrap());
        o.call(&["setup", n, &at, "1", name]);
        (0..5).for_each(|_| drop(o.call(&["approve"])));
        o
    });
    // Ana is connected with both. To each of them she is contact 1.
    for (o, name, n) in [(&b, "Ben", "1"), (&c, "Cara", "2")] {
        a.call(&["invite", name]);
        let s = a.call(&["state"]);
        o.call(&["accept", field(&s, "letters").last().unwrap(), "Ana"]);
        o.until(&["state"], |s| s.contains("\"standing\":\"connected\""));
        a.until(&["state"], |s| s.matches("\"standing\":\"connected\"").count() == n.parse().unwrap());
    }

    let g = field(&a.call(&["group-new", "Climbing", "Ana"]), "n")[0].to_string();
    for who in ["1", "2"] {
        a.call(&["group-invite", &g, who]);
    }
    let [bg, cg] = [(&b, "Ben"), (&c, "Cara")].map(|(o, name)| {
        let s = o.until(&["state"], |s| s.contains("\"invitations\":[{"));
        assert!(s.contains("\"title\":\"Climbing\",\"from\":\"Ana\""), "{s}");
        let id = o.id("1", "invite");
        let n = field(&o.call(&["group-yes", "1", &id, name]), "n")[0].to_string();
        assert!(o.call(&["state"]).contains("\"invitations\":[]"));
        o.until(&["group-page", &n], |s| s.contains("\"in\":true"));
        n
    });
    for o in [(&a, &g), (&b, &bg), (&c, &cg)] {
        let s = o.0.until(&["group-page", o.1], |s| s.contains("\"people\":3"));
        assert_eq!(field(&s, "founder"), ["true", "false", "false"], "{s}");
    }
    assert!(a.call(&["group-page", &g]).contains("\"asks_who_follows\":true"));

    a.call(&["write", &g, "Which day?", "", "0", "0"]);
    a.call(&["write", &g, "Saturday?", "", "0", "0"]);
    let s = b.until(&["talk", &bg], |s| s.contains("Saturday?"));
    assert!(s.contains("\"writer\":\"Ana\",") && s.contains("\"begins\":false"), "{s}");
    a.until(&["talk", &g], |s| s.contains("\"delivered\":2,\"of\":2"));
    let s = b.until(&["state"], |s| s.contains("\"last\":\"Saturday?\""));
    assert!(s.contains("\"group\":true,\"people\":3") && s.contains("\"writer\":\"Ana\""), "{s}");

    a.call(&["poll", &g, "Where?", "0", "Here", "There"]);
    let poll = b.id(&bg, "poll");
    b.call(&["vote", &bg, &poll, "1"]);
    a.until(&["talk", &g], |s| s.contains("\"text\":\"There\",\"count\":1"));

    a.call(&["group-act", &g, "remove", &a.member(&g, "Cara")]);
    a.until(&["group-page", &g], |s| s.contains("\"people\":2"));
    c.until(&["group-page", &cg], |s| s.contains("\"in\":false"));
    b.until(&["talk", &bg], |s| s.contains("Ana removed Cara"));

    b.call(&["group-leave", &bg, ""]);
    a.until(&["group-page", &g], |s| s.contains("\"people\":1"));
    a.until(&["talk", &g], |s| s.contains("Ben left"));
    let _ = std::fs::remove_dir_all(&root);
}

/// Two people come in with the link, one after the other, and neither of them is a contact.
#[test]
fn two_come_with_the_link() {
    let root = std::env::temp_dir().join(format!("groups-link-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    let host = suite_host::disk::DiskHost::open(&root.join("host")).unwrap();
    std::thread::spawn(move || suite_host::server::serve(l, Arc::new(host), None));
    let [a, b, c] = [("0", "Ana"), ("1", "Ben"), ("2", "Cara")].map(|(n, name)| {
        std::fs::create_dir_all(root.join(name)).unwrap();
        let o = One(App::open(&root.join(name), [7; 32]).unwrap());
        o.call(&["setup", n, &at, "1", name]);
        (0..5).for_each(|_| drop(o.call(&["approve"])));
        o
    });
    let g = field(&a.call(&["group-new", "Chess", "Ana"]), "n")[0].to_string();
    a.call(&["group-link", &g]);
    let link = field(&a.until(&["group-page", &g], |s| s.contains("allogroup1")), "link")[0].to_string();
    for (o, name, people) in [(&b, "Ben", "2"), (&c, "Cara", "3")] {
        let n = field(&o.call(&["group-ask", &link, name]), "n")[0].to_string();
        let s = a.until(&["group-page", &g], |s| s.contains("\"asking\":[{"));
        a.call(&["group-let-in", &g, field(&s[s.find("\"asking\":[{").unwrap()..], "key")[0], "yes"]);
        a.until(&["group-page", &g], |s| field(s, "people") == [people]);
        o.until(&["group-page", &n], |s| s.contains("\"in\":true"));
    }
    let _ = std::fs::remove_dir_all(&root);
}
