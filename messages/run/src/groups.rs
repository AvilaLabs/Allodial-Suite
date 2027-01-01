//! What the screen is told about groups.

use crate::json::Json;
use suite_messages::crowd::{is_group, pieces, Crowd, EVERYONE};
use suite_messages::group::list::{may, Act, Member, Mid};
use suite_messages::phone::{Body, Contact, Entry, Phone};
use suite_messages::what::{Id, What};

fn hexed(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// A member or a key, as it was given to the screen.
pub fn unhexed<const N: usize>(s: &str) -> Result<[u8; N], String> {
    let bad = || "This person isn’t in the group.".to_string();
    if s.len() != 2 * N || !s.is_ascii() {
        return Err(bad());
    }
    let b: Option<Vec<u8>> = (0..N).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).ok()).collect();
    b.and_then(|b| b.try_into().ok()).ok_or_else(bad)
}

/// Who we are in it, also when we aren't in it any more and only the old lines are left.
fn me(p: &Phone, n: u32) -> Option<Mid> {
    p.crowd(n).and_then(Crowd::group).map(|g| g.me)
}

pub fn name(p: &Phone, n: u32, m: &Mid) -> String {
    let name = p.name_of(n, m).0;
    if name.is_empty() {
        "Someone".into()
    } else {
        name
    }
}

/// A text with the names in it, and where they are, counted as the screen counts letters.
pub fn worded(p: &Phone, n: u32, text: &str) -> (String, Vec<(usize, usize, Mid)>) {
    let (mut out, mut at, mut long) = (String::new(), vec![], 0);
    for (before, m) in pieces(text) {
        long += before.encode_utf16().count();
        out.push_str(&before);
        if let Some(m) = m {
            let named = format!("@{}", if m == EVERYONE { "everyone".into() } else { name(p, n, &m) });
            let end = long + named.encode_utf16().count();
            at.push((long, end, m));
            out.push_str(&named);
            long = end;
        }
    }
    (out, at)
}

/// Who is named in what was begun and not sent, and how it reads. The draft itself stays in the form that is sent.
pub fn draft(j: &mut Json, p: &Phone, n: u32, draft: &str) {
    let named: Vec<Mid> = pieces(draft).into_iter().filter_map(|x| x.1).collect();
    if !is_group(n) || named.is_empty() {
        return;
    }
    j.put("draft_said", &p.spoken(n, draft));
    j.list("draft_named", |j| {
        for m in named {
            j.object(|j| {
                j.put("id", &hexed(&m));
                j.put("name", &name(p, n, &m));
            });
        }
    });
}

/// The text of a message, and the mentions in it.
pub fn text(j: &mut Json, p: &Phone, n: u32, key: &str, text: &str) {
    if !is_group(n) {
        return j.put(key, text);
    }
    let (out, at) = worded(p, n, text);
    j.put(key, &out);
    if !at.is_empty() {
        let me = me(p, n);
        j.list("mentions", |j| {
            for (from, to, m) in at {
                j.object(|j| {
                    j.num("from", from);
                    j.num("to", to);
                    j.put("id", &hexed(&m));
                    j.flag("me", Some(m) == me || m == EVERYONE);
                });
            }
        });
    }
}

/// How long messages stay, in words.
fn span(seconds: u64) -> String {
    let (n, unit) = match seconds {
        s if s % 604_800 == 0 => (s / 604_800, "week"),
        s if s % 86_400 == 0 => (s / 86_400, "day"),
        s if s % 3600 == 0 => (s / 3600, "hour"),
        s if s % 60 == 0 => (s / 60, "minute"),
        s => (s, "second"),
    };
    format!("{n} {unit}{}", if n == 1 { "" } else { "s" })
}

/// A change of the group as a sentence.
fn changed(p: &Phone, n: u32, by: &Mid, kind: u8, who: &Mid, text: &str) -> String {
    let me = me(p, n);
    let (i, you) = (Some(*by) == me, Some(*who) == me);
    let a = if i { "You".into() } else { name(p, n, by) };
    let b = if you { "you".into() } else { name(p, n, who) };
    let has = if i { "have" } else { "has" };
    match kind {
        0 => format!("{a} started the group"),
        1 => format!("{a} added {b}"),
        2 => format!("{a} removed {b}"),
        3 if you => "You’re an admin now".into(),
        3 => format!("{a} made {b} an admin"),
        4 if you => "You’re no longer an admin".into(),
        4 => format!("{b} is no longer an admin"),
        5 => format!("{a} left"),
        6 => format!("{a} {has} a new phone"),
        7 => format!("{a} changed the name to {text}"),
        8 => format!("{a} changed the description"),
        9 => format!("{a} changed the picture"),
        10 => match text.parse() {
            Ok(0) | Err(_) => format!("{a} turned off disappearing messages"),
            Ok(s) => format!("{a} set messages to disappear after {}", span(s)),
        },
        11 => format!("{a} changed the member permissions"),
        12 => format!("{a} created an invitation link"),
        13 => format!("{a} turned off the invitation link"),
        14 => format!("{a} let everyone add people"),
        15 => format!("{a} let only admins add people"),
        _ if you => "Your removal was undone".into(),
        _ => format!("{b}'s removal was undone"),
    }
}

/// The line for what is only found around groups. None for what looks as it does between two.
pub fn short(p: &Phone, n: u32, e: &Entry) -> Option<String> {
    Some(match e.what()? {
        What::Changed { by, kind, who, text } => changed(p, n, by, *kind, who, text),
        What::Invite { title, .. } if e.mine => format!("You invited them to {title}"),
        What::Invite { title, .. } => format!("Invites you to {title}"),
        What::Poll { question, .. } => question.clone(),
        What::Offer { group: true, .. } => "Invites you to a new group".into(),
        What::Offer { .. } => "Wants to add you to their contacts".into(),
        _ => return None,
    })
}

/// The entries of the kinds that are only found around groups.
pub fn entry(j: &mut Json, p: &Phone, c: &Contact, e: &Entry) -> bool {
    let n = c.n;
    match &e.body {
        Body::Said(What::Changed { by, kind, who, text }) => {
            j.put("kind", "change");
            let mut said = changed(p, n, by, *kind, who, text);
            if p.added_late(n, e) {
                said.push_str(". They can’t see earlier messages.");
            }
            j.put("text", &said);
            j.num("change", kind);
            j.put("who", &hexed(who));
            // A removal that doesn't count any more can be said again, by whoever may.
            let may = || p.crowd(n).and_then(Crowd::group).is_some_and(|g| g.could_do(&Act::Remove(*who)));
            if *kind == 16 && may() {
                j.flag("may_remove", true);
            }
        }
        Body::Said(What::Invite { group, title, people }) => {
            j.put("kind", "invite");
            j.put("text", title);
            j.list("people", |j| people.iter().for_each(|x| j.text(x)));
            j.flag("answered", e.played || joined(p, group));
        }
        Body::Said(What::Offer { group, letters }) => {
            j.put("kind", "offer");
            j.put("text", &short(p, n, e).unwrap_or_default());
            j.flag("group", *group);
            j.put("letters", letters);
        }
        Body::Said(What::Poll { question, answers, several }) => {
            j.put("kind", "poll");
            j.put("text", question);
            j.flag("several", *several);
            let me = me(p, n);
            let Some(a) = &e.among else { return true };
            let tally = a.tally(answers.len());
            let mut voters: Vec<&Mid> = tally.iter().flatten().collect();
            voters.sort();
            voters.dedup();
            j.num("voters", voters.len());
            j.list("answers", |j| {
                for (text, chose) in answers.iter().zip(&tally) {
                    j.object(|j| {
                        j.put("text", text);
                        j.num("count", chose.len());
                        j.flag("mine", me.is_some_and(|m| chose.contains(&m)));
                        j.list("who", |j| chose.iter().for_each(|m| face(j, p, n, m)));
                    });
                }
            });
            if let Some((_, by)) = a.ended() {
                j.put("ended_by", &name(p, n, &by));
            }
            let admin = p.crowd(n).and_then(Crowd::group).is_some_and(|g| g.state().is_admin(&g.me));
            j.flag("may_end", a.ended().is_none() && (e.mine || admin));
        }
        _ => return false,
    }
    true
}

fn face(j: &mut Json, p: &Phone, n: u32, m: &Mid) {
    j.object(|j| {
        let (_, contact) = p.name_of(n, m);
        j.put("id", &hexed(m));
        j.put("name", &name(p, n, m));
        if let Some(k) = contact {
            j.num("n", k);
        }
    });
}

/// Which messages of a group follow another of the same writer, so that they need no name of their own.
pub fn follows(c: &Contact) -> std::collections::HashSet<Id> {
    let mut all = std::collections::HashSet::new();
    let mut last = None;
    for e in c.in_order().into_iter().filter(|e| !e.hidden()) {
        let said = matches!(e.what(), Some(What::Text { .. } | What::File { .. } | What::Poll { .. }));
        let by = e.among.as_ref().filter(|_| said).map(|a| a.by);
        if by.is_some() && by == last {
            all.insert(e.id);
        }
        last = by;
    }
    all
}

/// What a message in a group has beyond one between two.
pub fn among(j: &mut Json, p: &Phone, c: &Contact, e: &Entry, begins: bool) {
    let (n, Some(a), Some(w)) = (c.n, &e.among, p.crowd(c.n)) else { return };
    if matches!(e.what(), Some(What::Changed { .. })) {
        return;
    }
    j.put("by", &hexed(&a.by));
    j.put("writer", &name(p, n, &a.by));
    if let Some(k) = p.name_of(n, &a.by).1 {
        j.num("contact", k);
    }
    j.flag("begins", begins);
    j.flag("hidden", w.hidden.contains(&a.by));
    j.flag("twin", a.twin);
    j.flag("pinned", w.pinned().contains(&e.id));
    if let Some(m) = &a.removed {
        j.put("removed_by", &if me(p, n) == Some(*m) { "you".into() } else { name(p, n, m) });
    }
    if e.mine {
        let meant = w.meant(e);
        j.num("delivered", meant.iter().filter(|m| a.had.contains_key(*m)).count());
        j.num("of", meant.len());
    }
    let me = me(p, n);
    j.list("reacted", |j| {
        for (m, mark) in a.marks() {
            j.object(|j| {
                j.put("id", &hexed(&m));
                j.put("name", &name(p, n, &m));
                j.put("mark", mark);
                j.flag("me", Some(m) == me);
            });
        }
    });
}

/// Who was meant to get a message, and when we heard that they have it.
pub fn delivered(j: &mut Json, p: &Phone, c: &Contact, e: &Entry) {
    let (n, Some(a), Some(w)) = (c.n, &e.among, p.crowd(c.n)) else { return };
    j.list("people", |j| {
        for m in w.meant(e) {
            j.object(|j| {
                j.put("name", &name(p, n, &m));
                if let Some(k) = p.name_of(n, &m).1 {
                    j.num("n", k);
                }
                if let Some(at) = a.had.get(&m) {
                    j.num("at", at);
                }
            });
        }
    });
}

/// What the list of conversations has for a group.
pub fn row(j: &mut Json, p: &Phone, c: &Contact) {
    j.flag("group", true);
    let Some(w) = p.crowd(c.n) else { return };
    let g = w.group().filter(|g| g.is_member());
    j.num("people", g.map_or(0, |g| g.state().members.len()));
    j.num("mentions", w.called);
    j.num("notify", w.notify);
    // Somebody with the link waits to be let in, and we could do that.
    j.num("asking", g.filter(|g| g.state().may(&g.me, may::ADD)).map_or(0, |g| g.asking().len()));
    j.flag("asked", w.asks_at().is_some() && w.group().is_none());
    waiting(j, p, c.n);
    picture(j, p, c.n);
    j.list("faces", |j| {
        // Ourselves only if there aren't three others.
        let mut all: Vec<&Member> = g.iter().flat_map(|g| &g.state().members).collect();
        all.sort_by_key(|m| g.is_some_and(|g| m.id == g.me));
        all.into_iter().take(3).for_each(|m| face(j, p, c.n, &m.id));
    });
}

/// Who wrote the line that stands under the name of a group.
pub fn writer(j: &mut Json, p: &Phone, c: &Contact, e: &Entry) {
    if let Some(a) = e.among.as_ref().filter(|_| !matches!(e.what(), Some(What::Changed { .. }))) {
        if matches!(e.body, Body::Said(_)) {
            j.put("writer", &name(p, c.n, &a.by));
        }
    }
}

/// Whether we are in this group.
fn joined(p: &Phone, group: &[u8; 32]) -> bool {
    p.contacts.iter().any(|c| {
        let g = c.crowd.as_ref().and_then(|w| w.group());
        g.is_some_and(|g| g.id() == group && g.is_member())
    })
}

/// The invitations that have no answer yet, of each group the last one.
pub fn invitations(j: &mut Json, p: &Phone) {
    let mut all = std::collections::BTreeMap::new();
    for c in p.contacts.iter().filter(|c| c.crowd.is_none()) {
        for e in c.log.values().filter(|e| !e.mine && !e.played && !e.hidden()) {
            let Some(What::Invite { group, title, people }) = e.what() else { continue };
            if !joined(p, group) && all.get(group).is_none_or(|x: &(u64, _, _, _, _)| x.0 <= e.at) {
                all.insert(*group, (e.at, c, e.id, title, people));
            }
        }
    }
    j.list("invitations", |j| {
        for (at, c, id, title, people) in all.values() {
            j.object(|j| {
                j.num("n", c.n);
                j.put("id", &hexed(id));
                j.put("title", title);
                j.put("from", if c.name.is_empty() { &c.their_name } else { &c.name });
                j.num("at", at);
                j.list("people", |j| people.iter().for_each(|x| j.text(x)));
            });
        }
    });
}

/// How many of the unread in a chat are invitations. Each has a row of its own until it is answered, and after that
/// there is nothing left to read.
pub fn counted_apart(c: &Contact) -> u32 {
    if c.crowd.is_some() || c.unread == 0 {
        return 0;
    }
    let mut theirs: Vec<&Entry> = c.log.values().filter(|e| !e.mine && !e.hidden()).collect();
    theirs.sort_by_key(|e| std::cmp::Reverse(e.place()));
    let apart = theirs.iter().take(c.unread as usize);
    apart.filter(|e| matches!(e.what(), Some(What::Invite { .. }))).count() as u32
}

/// The contacts who are invited and aren't in it.
fn waiting(j: &mut Json, p: &Phone, n: u32) {
    let all = p.waiting(n);
    if !all.is_empty() {
        j.list("waiting", |j| all.iter().for_each(|k| j.object(|j| j.num("n", k))));
    }
}

/// The group's picture, named by what is in it.
fn picture(j: &mut Json, p: &Phone, n: u32) {
    let Some(g) = p.crowd(n).and_then(Crowd::group) else { return };
    let picture = &g.state().picture;
    if !picture.is_empty() {
        j.put("face", &hexed(&suite_core::crypto::sha256(picture)[..8]));
    }
}

/// The page of a group.
pub fn page(j: &mut Json, p: &Phone, c: &Contact) {
    let n = c.n;
    let Some(w) = p.crowd(n) else { return };
    j.num("n", n);
    j.put("title", &c.name);
    j.num("notify", w.notify);
    let g = w.group().filter(|g| g.is_member() && w.left.is_none());
    j.flag("in", g.is_some());
    let Some(g) = g else { return };
    let s = g.state();
    picture(j, p, n);
    waiting(j, p, n);
    if let Some(at) = p.missing(c) {
        j.num("kept_at", at);
    }
    j.put("about", &s.about);
    j.put("me", &hexed(&g.me));
    j.num("people", s.members.len());
    j.num("timer", s.gone);
    // The admins from the top down, then those of them whom we know, and then the others.
    let mut members: Vec<&Member> = s.members.iter().collect();
    members.sort_by_key(|m| match s.admins.iter().position(|a| *a == m.id) {
        Some(i) => (0, i),
        None => (if p.name_of(n, &m.id).1.is_some() { 1 } else { 2 }, 0),
    });
    j.list("members", |j| {
        for m in members {
            j.object(|j| {
                let known = p.name_of(n, &m.id).1.and_then(|k| p.contact(k));
                j.put("id", &hexed(&m.id));
                j.put("name", &name(p, n, &m.id));
                if let Some(k) = known {
                    j.num("contact", k.n);
                }
                let admin = s.is_admin(&m.id);
                j.flag("admin", admin);
                j.flag("founder", m.by == m.id);
                j.flag("me", m.id == g.me);
                j.flag("hidden", w.hidden.contains(&m.id));
                let checked = known.map_or("", |k| match () {
                    _ if k.met => "person",
                    _ if k.compared => "phone",
                    _ => "",
                });
                j.put("checked", checked);
                if m.by != m.id {
                    j.put("added_by", &if m.by == g.me { "you".into() } else { name(p, n, &m.by) });
                }
                if m.id != g.me {
                    j.flag("remove", g.could_do(&Act::Remove(m.id)));
                    j.flag("make_admin", !admin && g.could_do(&Act::Admin { who: m.id, on: true }));
                    j.flag("admin_back", admin && g.could_do(&Act::Admin { who: m.id, on: false }));
                }
            });
        }
    });
    j.key("buttons").object(|j| {
        j.flag("write", s.may(&g.me, may::WRITE));
        j.flag("add", s.may(&g.me, may::ADD));
        j.flag("pin", s.may(&g.me, may::PIN));
        j.flag("name", g.could_do(&Act::Name(String::new())));
        j.flag("about", g.could_do(&Act::About(String::new())));
        j.flag("timer", g.could_do(&Act::Gone(1)));
        j.flag("may", g.could_do(&Act::May(s.may ^ may::ADD)));
        j.flag("open_link", g.could_do(&Act::Link(Some([1; 32]))));
        j.flag("close_link", s.link.is_some() && g.could_do(&Act::Link(None)));
    });
    j.key("everybody").object(|j| {
        j.flag("write", s.may & may::WRITE != 0);
        j.flag("add", s.may & may::ADD != 0);
        j.flag("name", s.may & may::NAME != 0);
        j.flag("pin", s.may & may::PIN != 0);
    });
    if let Some(l) = p.link(n) {
        j.put("link", &l.letters());
    }
    j.list("asking", |j| {
        for (key, name) in g.asking() {
            j.object(|j| {
                j.put("key", &hexed(&key));
                j.put("name", &name);
            });
        }
    });
    j.list("pinned", |j| {
        for id in w.pinned() {
            // What was taken away since isn't said again here.
            let Some(e) = c.entry(&id).filter(|e| !matches!(e.what(), Some(What::Taken))) else { continue };
            if e.among.as_ref().is_some_and(|a| a.removed.is_some()) {
                continue;
            }
            j.object(|j| {
                j.put("id", &hexed(&id));
                j.put("text", &p.spoken(n, &crate::app::short(e)));
                if let Some(a) = &e.among {
                    j.put("writer", &name(p, n, &a.by));
                }
            });
        }
    });
    // Those whom somebody else added since we last wrote.
    j.list("fresh", |j| {
        for m in s.members.iter().filter(|m| w.fresh.contains(&m.id)) {
            j.object(|j| {
                j.put("name", &name(p, n, &m.id));
                j.put("added_by", &name(p, n, &m.by));
            });
        }
    });
    j.flag("asks_who_follows", p.asks_who_follows(n));
}
