//! What the screen is told about a game.

use crate::json::Json;
use suite_messages::games::{name, Play, View, LIAR, SKETCH};
use suite_messages::phone::{Contact, Entry, Phone};

fn put(j: &mut Json, v: &View) {
    put_as(j, "view", v);
}

fn tells_after(play: &Play) -> bool {
    [LIAR, SKETCH].contains(&play.start.kind)
}

fn put_as(j: &mut Json, name: &str, v: &View) {
    j.key(name).object(|j| v.iter().for_each(|(k, v)| j.put(k, v)));
}

/// One line for the list of people.
pub fn short(p: &Phone, n: u32, e: &Entry) -> String {
    let Some(play) = &e.play else { return String::new() };
    let what = name(play.start.kind).filter(|_| play.start.is_known()).unwrap_or("A new game");
    let how = match play.end() {
        Some(_) if play.apart => "It couldn't be finished",
        Some(end) => match end.won {
            Some(w) if w == e.side() => "You won",
            Some(_) => "They won",
            None => "Nobody won",
        },
        None if !play.start.is_known() => "It needs a newer version",
        None if p.my_turn(n, e) => "Your turn",
        None => "Their turn",
    };
    format!("{what}. {how}")
}

pub fn entry(j: &mut Json, p: &Phone, c: &Contact, e: &Entry) {
    let Some(play) = &e.play else { return };
    let (side, known) = (e.side(), play.start.is_known());
    j.put("kind", "game");
    j.num("game", if known { play.start.kind } else { 0 });
    j.put("text", name(play.start.kind).filter(|_| known).unwrap_or("A new game"));
    if !known {
        return;
    }
    let turn = p.my_turn(c.n, e);
    j.flag("turn", turn);
    j.flag("theirs_too", play.end().is_none() && play.awaits(1 - side));
    j.flag("tossing", play.tossing());
    j.num("begins", play.start.begins as u8);
    if let Some(f) = play.first() {
        j.flag("first", f == side);
    }
    j.num("from", play.from());
    j.num("steps", play.order.len());
    j.num("seen", play.seen);
    j.flag("bad", play.bad);
    if let Some(end) = play.end() {
        j.put("end", end.won.map_or("draw", |w| if w == side { "won" } else { "lost" }));
        j.put("why", end.why);
    }
    let score = c.score.get(&play.start.kind).copied().unwrap_or_default();
    j.list("score", |j| score.iter().for_each(|n| j.text(&n.to_string())));
    put(j, &p.view(c.n, e, None));
}

/// The game before its move number `k`, and that move.
pub fn at(j: &mut Json, p: &Phone, n: u32, e: &Entry, k: usize) {
    let Some(play) = &e.play else { return };
    if let Some((side, m)) = play.step(k) {
        j.flag("mine", side == e.side());
        j.put("move", &m.iter().map(|b| format!("{b:02x}")).collect::<String>());
    }
    if let Some(f) = play.first() {
        j.flag("first", f == e.side());
    }
    put(j, &p.view(n, e, Some(k)));
    if tells_after(play) {
        // What was under the cups, or whether a guess was right, is only known after the move.
        put_as(j, "after", &p.view(n, e, Some(k + 1)));
    }
}

/// All of a game that nobody plays, as it is told for the real ones.
pub fn demo(j: &mut Json, play: &Play, from: usize) {
    let own = [1; 32];
    let first = play.first() == Some(0);
    j.num("game", play.start.kind);
    j.num("steps", play.order.len());
    j.num("from", from);
    j.flag("first", first);
    j.list("all", |j| {
        for k in from..play.order.len() {
            j.object(|j| {
                let Some((side, m)) = play.step(k) else { return };
                j.flag("mine", side == 0);
                j.flag("first", first);
                j.put("move", &m.iter().map(|b| format!("{b:02x}")).collect::<String>());
                put(j, &play.view(0, &own, Some(k)));
                if tells_after(play) {
                    put_as(j, "after", &play.view(0, &own, Some(k + 1)));
                }
            });
        }
    });
    put(j, &play.view(0, &own, None));
}
