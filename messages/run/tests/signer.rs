//! A phone whose key is on a signing device, against a real host. What Allodial Key answers is made up here from the words, in the form
//! that it has (PROTOCOL.md section 14 there). The signatures, which need the exchange with the device, are tried in `messages/src/device.rs`
//! with answers of the key app's own code.

use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use suite_messages::cbor::Value;
use suite_messages::tree::Branch;
use suite_messages_run::app::App;

const ABOUT: &str = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const OTHER: &str = "legal winner thank year wave sausage worth useful legal winner thank yellow";

fn start(folder: &Path) -> App {
    std::fs::create_dir_all(folder).unwrap();
    App::open(folder, [7; 32]).unwrap()
}

fn raw(app: &App, a: &[&[u8]]) -> Result<Vec<u8>, String> {
    app.call(&a.iter().map(|s| s.to_vec()).collect::<Vec<_>>())
}

fn call(app: &App, a: &[&str]) -> Result<String, String> {
    let b = raw(app, &a.iter().map(|s| s.as_bytes()).collect::<Vec<_>>())?;
    Ok(String::from_utf8(b).unwrap())
}

/// What is asked, and the wallet and the generation of it.
fn asked(app: &App) -> (String, u32, u32) {
    let q = Value::read(&raw(app, &[b"device-ask"]).unwrap()).unwrap();
    let [method, params] = q.fields(["method", "params"]).unwrap();
    let (Value::Text(method), Value::Map(params)) = (method, params) else { panic!() };
    let num = |name| match params.iter().find(|(k, _)| k == name) {
        Some((_, Value::Num(n))) => *n as u32,
        _ => 0,
    };
    (method.clone(), num("wallet"), num("generation"))
}

/// What the key app would give for it, from these words.
fn answer(app: &App, words: &str, marks: &[u8]) -> Vec<u8> {
    let seed = suite_core::keys::seed(words).unwrap();
    let (method, wallet, generation) = asked(app);
    let result = match &method[..] {
        "authority_get_watchonly" => {
            let w = Branch::watch(&seed, wallet);
            Value::map([
                ("chain_code", Value::bytes(&w.chain)),
                ("pubkey", Value::bytes(&w.key)),
                ("hash_owner", Value::bytes(&w.hash_owner)),
            ])
        }
        "authority_get_everyday" => {
            let b = Branch::everyday(&seed, wallet, generation);
            let one = Value::List(vec![Value::bytes(&b.chain), Value::bytes(&b.key)]);
            Value::map([("branches", Value::List(vec![one]))])
        }
        other => panic!("can't answer {other}"),
    };
    let mut out = vec![1, marks.len() as u8];
    for m in marks {
        out.extend([*m; 8]);
        out.push(3);
    }
    out.extend(result.write());
    out
}

/// Answers for as long as something is asked, and gives what was asked.
fn walk(app: &App, mut state: String) -> (Vec<String>, String) {
    let mut asked_for = vec![];
    while state.contains("\"device\":{") {
        let (method, wallet, generation) = asked(app);
        if method == "authority_replace_many" {
            break;
        }
        asked_for.push(format!("{} {wallet} {generation}", method.trim_start_matches("authority_get_")));
        let a = answer(app, ABOUT, &[1]);
        state = String::from_utf8(raw(app, &[b"device-answer", &a]).unwrap()).unwrap();
    }
    (asked_for, state)
}

/// A host on this computer, and where it is.
fn hosted(root: &Path) -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    let host = suite_host::disk::DiskHost::open(&root.join("host")).unwrap();
    std::thread::spawn(move || suite_host::server::serve(l, Arc::new(host), None));
    at
}

#[test]
fn somebody_new_is_asked_for_a_name_after_the_device() {
    let root = std::env::temp_dir().join(format!("signer-new-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let at = hosted(&root);
    let a = start(&root.join("a"));
    let (all, s) = walk(&a, call(&a, &["begin-signer", &at, "1", ""]).unwrap());
    assert!(all.len() == 5 && s.contains("\"ready\":false,") && s.contains("\"nameless\":true"), "{s}");
    // With the name, what the device gave is used again.
    let s = call(&a, &["begin-signer", &at, "1", "Ana"]).unwrap();
    assert!(s.contains("\"ready\":true") && !s.contains("\"device\""), "{s}");
    a.stop();

    // Somebody who leaves the device there and types words after all isn't asked for a name again.
    let b = start(&root.join("b"));
    let (_, s) = walk(&b, call(&b, &["begin-signer", &at, "1", ""]).unwrap());
    assert!(s.contains("\"nameless\":true"), "{s}");
    let s = call(&b, &["begin", OTHER, &at, "1", "Ben"]).unwrap();
    assert!(s.contains("\"ready\":true") && !s.contains("\"nameless\""), "{s}");
    b.stop();
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn set_up_and_restored_with_a_device() {
    let root = std::env::temp_dir().join(format!("signer-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let at = hosted(&root);
    let folder: PathBuf = root.join("a");
    let a = start(&folder);

    assert!(raw(&a, &[b"device-ask"]).is_err());
    let s = call(&a, &["begin-signer", &at, "1", "Ana"]).unwrap();
    assert!(s.contains("\"signer\":true,\"why\":\"setup\",\"step\":1,\"of\":5"), "{s}");
    // Nothing here can stand in for the device.
    assert!(call(&a, &["approve"]).is_err());
    let first = answer(&a, ABOUT, &[1]);
    let several = answer(&a, ABOUT, &[1, 2]);
    assert_eq!(
        raw(&a, &[b"device-answer", &several]).unwrap_err(),
        "Your key has several seeds. Messages doesn’t work with those yet."
    );
    for bad in [&first[..first.len() - 1], &[], &[1, 0]] {
        assert_eq!(raw(&a, &[b"device-answer", bad]).unwrap_err(), "This isn’t what the device was asked for.");
    }
    let s = String::from_utf8(raw(&a, &[b"device-answer", &first]).unwrap()).unwrap();
    // The next one has to be from the same key.
    let another = answer(&a, ABOUT, &[2]);
    assert_eq!(
        raw(&a, &[b"device-answer", &another]).unwrap_err(),
        "This is a different key. Use the one you set Messages up with."
    );
    let (all, s) = walk(&a, s);
    assert_eq!(all.len() + 1, 5);
    assert!(s.contains("\"ready\":true") && s.contains("\"own\":true,\"signer\":true"), "{s}");

    // The mark is kept with the settings.
    a.stop();
    drop(a);
    let a = start(&folder);
    call(&a, &["open-old"]).unwrap();
    let another = answer(&a, ABOUT, &[2]);
    assert!(raw(&a, &[b"device-answer", &another]).unwrap_err().starts_with("This is a different key."));
    let (all, s) = walk(&a, call(&a, &["state"]).unwrap());
    assert_eq!(all, ["everyday 83696576 0", "everyday 83696576 1"]);
    assert!(!s.contains("\"device\""), "{s}");

    // Somebody to tell of a new key later.
    let b = start(&root.join("b"));
    let s = call(&b, &["begin", OTHER, &at, "1", "Ben"]).unwrap();
    assert!(s.contains("\"ready\":true"), "{s}");
    call(&a, &["invite", "Ben"]).unwrap();
    let s = call(&a, &["state"]).unwrap();
    let letters = s.split("\"letters\":\"").nth(1).unwrap().split('"').next().unwrap().to_string();
    call(&b, &["accept", &letters, "Ana"]).unwrap();
    let until = |app: &App, what: &str| {
        let end = Instant::now() + Duration::from_secs(60);
        while !call(app, &["state"]).unwrap().contains(what) {
            assert!(Instant::now() < end, "waited for {what}");
            std::thread::sleep(Duration::from_millis(50));
        }
    };
    until(&a, "\"standing\":\"connected\",");
    until(&b, "\"standing\":\"connected\",");
    // He asks her to prove that it is her. The same request comes again with the same number, also after the app was closed.
    call(&b, &["ask", "1", "the new number"]).unwrap();
    until(&a, "\"last_kind\":\"ask\"");
    let talk = call(&a, &["talk", "1"]).unwrap();
    let ask = talk[..talk.find("\"kind\":\"ask\"").unwrap()].rsplit("\"id\":\"").next().unwrap()[..32].to_string();
    assert!(call(&a, &["prove", "1", &ask, "1"]).unwrap().contains("\"why\":\"proof\""));
    let q = raw(&a, &[b"device-ask"]).unwrap();
    assert_eq!(raw(&a, &[b"device-ask"]).unwrap(), q);
    // A signature that isn't one changes nothing, and the question stays.
    let wrong = Value::map([("signatures", Value::List(vec![]))]).write();
    let wrong = [&[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3][..], &wrong].concat();
    assert_eq!(raw(&a, &[b"device-answer", &wrong]).unwrap_err(), "This isn’t what the device was asked for.");
    assert_eq!(raw(&a, &[b"device-ask"]).unwrap(), q);
    a.stop();
    drop(a);
    let a = start(&root.join("a"));
    call(&a, &["prove", "1", &ask, "1"]).unwrap();
    assert_eq!(raw(&a, &[b"device-ask"]).unwrap(), q);
    call(&a, &["refuse"]).unwrap();
    call(&a, &["prove", "1", &ask, "1"]).unwrap();
    assert_eq!(raw(&a, &[b"device-ask"]).unwrap(), q);
    a.stop();

    // The same key on a new phone, begun as if it were the first.
    let new = start(&root.join("a2"));
    let s = call(&new, &["begin-signer", &at, "1", "Ana"]).unwrap();
    let (all, s) = walk(&new, s);
    assert!(all.len() == 5 && s.contains("\"ready\":false,") && s.contains("\"before\":"), "{s}");
    // Nothing that the device gave is asked for again, and the generations are tried until nothing comes.
    let s = call(&new, &["back-signer", &at, "1", "", "0"]).unwrap();
    // The earlier phone isn't reported while this one goes on, so a failure on the way shows as one.
    assert!(!s.contains("\"before\""), "{s}");
    let (all, s) = walk(&new, s);
    assert_eq!(all, ["everyday 67726584 1", "everyday 67726584 2", "everyday 83696576 1"], "{s}");
    // A book with him in it is written only in the next six minutes, too long to wait here, so there is nobody to tell of the new key.
    assert!(s.contains("\"ready\":true") && s.contains("\"restored\":0,"), "{s}");
    new.stop();

    // Somebody who goes straight to restoring is asked for every generation.
    let third = start(&root.join("a3"));
    let s = call(&third, &["back-signer", &at, "1", "", "0"]).unwrap();
    let (all, s) = walk(&third, s);
    // Three generations of the everyday key, three watch-only keys and the key for old messages. Generation 1 is known from looking.
    assert!(all.len() >= 3 + 4 && s.contains("\"restored\":"), "{all:?} {s}");
    third.stop();
    b.stop();
    std::fs::remove_dir_all(&root).unwrap();
}
