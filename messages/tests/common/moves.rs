// A move that somebody could make, from what is shown of a game. Used by the tests of the games and by the storm.

pub fn any_move(kind: u8, view: &[(&'static str, String)], below: &mut dyn FnMut(usize) -> usize) -> Option<Vec<u8>> {
    let get = |k: &str| view.iter().find(|(n, _)| *n == k).map_or("", |(_, v)| v);
    let nums = |k: &str| get(k).split([' ', '-', ',']).filter_map(|n| n.parse::<i64>().ok()).collect::<Vec<_>>();
    let mut pick = |all: Vec<Vec<u8>>| (!all.is_empty()).then(|| all[below(all.len())].clone());
    let steps = |k: &str| get(k).split_whitespace().map(|m| m.split('-').map(|n| n.parse().unwrap()).collect()).collect();
    match kind {
        1 => {
            let m = nums("moves");
            pick((0..7).filter(|c| m.iter().filter(|x| *x == c).count() < 6).map(|c| vec![c as u8]).collect())
        }
        2 => {
            let mut m: Vec<u8> = (0..4).map(|_| below(256) as u8).collect();
            m.extend([below(255) as u8, 255, below(60) as u8, (below(100) as i8 - 60) as u8]);
            if get("hand") == "1" {
                let at = |b: &str| b.split_once(',').map(|(x, y)| (x.parse::<i64>().unwrap(), y.parse::<i64>().unwrap()));
                let balls: Vec<(i64, i64)> = get("balls").split(' ').skip(1).filter_map(at).collect();
                let (x, y) = loop {
                    let p = (500 + below(14_800) as i64, 500 + below(30_600) as i64);
                    if balls.iter().all(|b| (b.0 - p.0).pow(2) + (b.1 - p.1).pow(2) > 940 * 940) {
                        break p;
                    }
                };
                m.extend((x as u16).to_be_bytes());
                m.extend((y as u16).to_be_bytes());
            }
            Some(m)
        }
        3 => {
            let gone: Vec<i64> = get("theirs").split_whitespace().map(|s| s.split_once('-').unwrap().0.parse().unwrap()).collect();
            let mut free: Vec<u8> = (0..100).filter(|c| !gone.contains(&i64::from(*c))).collect();
            let n = get("salvo").parse::<usize>().ok()?;
            Some((0..n).map(|_| free.swap_remove(below(free.len()))).collect())
        }
        4 | 6 => pick(steps("can")),
        5 => {
            let side = below(1600) as i16 - 800;
            let far = 1500 * 16 + below(9000) as u16;
            Some([side.to_be_bytes(), far.to_be_bytes()].concat())
        }
        7 => pick(nums("can").into_iter().map(|c| vec![c as u8]).collect()),
        8 => pick((0..60).filter(|l| !nums("moves").contains(l)).map(|l| vec![l as u8]).collect()),
        9 => {
            let m = nums("moves");
            // Close to the others, so that somebody wins.
            let near = |c: &i64| m.is_empty() || m.iter().any(|x| (x % 15 - c % 15).abs() < 2 && (x / 15 - c / 15).abs() < 2);
            pick((0..225).filter(|c| !m.contains(c) && near(c)).map(|c| vec![c as u8]).collect())
        }
        14 => pick(nums("can").into_iter().map(|c| vec![c as u8]).collect()),
        15 => {
            let left = nums("left").iter().sum::<i64>() as u8;
            let last = nums("bids").rchunks(3).next().map_or((0, 6), |b| (b[0] as u8, b[1] as u8));
            let more = |c: u8, f: u8| (c, f) > last && c <= last.0 + 2;
            let mut all: Vec<_> = (1..=left).flat_map(|c| (2..=6).map(move |f| (c, f))).filter(|b| more(b.0, b.1)).map(|b| vec![b.0, b.1]).collect();
            if last.0 > 0 {
                all.extend(vec![vec![0]; 3 + all.len() / 3]);
            }
            pick(all)
        }
        16 if get("phase") == "draw" => {
            let thing = get("choices").split(' ').filter_map(|c| c.split('-').next()?.parse::<u16>().ok()).next()?;
            let ink = [0x13, 3, 8, 90, 90, 40, 20, 246, 30];
            let [a, b] = thing.to_be_bytes();
            let part = [&[1][..], &ink].concat();
            let last = [&[2, a, b][..], &ink].concat();
            pick(if nums("parts") == [1] { vec![last] } else { vec![part, last.clone(), last] })
        }
        16 => {
            // Letters from the twelve, each once.
            let mut left = get("their_letters").as_bytes().to_vec();
            let n = get("their_word").len();
            let guess: Vec<u8> = (0..n).map(|_| left.swap_remove(below(left.len()))).collect();
            let before = get("their_guesses").split(' ').any(|g| g.as_bytes() == guess);
            Some(if before || below(5) == 0 { vec![4] } else { [&[3][..], &guess].concat() })
        }
        18 => {
            let (side, fast) = (below(560) as i16 - 280, 28_500 + below(4000) as u16);
            Some([side.to_be_bytes(), fast.to_be_bytes()].concat())
        }
        20 => {
            let (angle, power, phase) = (below(65_536), 300 + below(3000), below(get("turn").parse().ok()?));
            Some([angle, power, phase].iter().flat_map(|n| (*n as u16).to_be_bytes()).collect())
        }
        21 => {
            // Not on top of another one.
            let side = if get("side") == "0" { 1.0 } else { -1.0 };
            let on: Vec<Vec<f64>> = get("discs").split_whitespace().map(|d| d.split(',').map(|n| n.parse().unwrap()).collect()).collect();
            let mut tries = 0;
            let place = loop {
                tries += 1;
                let p = below(15_000) as i16 - 7500;
                let a = f64::from(p) / 65_536.0 * std::f64::consts::TAU;
                let (x, y) = (305.0 * a.sin() * side, -305.0 * a.cos() * side);
                if on.iter().all(|d| (d[1] / 64.0 - x).hypot(d[2] / 64.0 - y) > 41.0) || tries > 999 {
                    break p;
                }
            };
            let (aim, power) = (below(3000) as i16 - 1500, 500 + below(2400) as i16);
            Some([place, aim, power].iter().flat_map(|n| n.to_be_bytes()).collect())
        }
        17 => Some((0..2).flat_map(|_| (below(3200) as i16 - 1600).to_be_bytes()).collect()),
        _ => None,
    }
}

/// Something that can be noted in a round against the clock: a word, or a throw right now. `ms` is the time in milliseconds.
pub fn any_find(view: &[(&'static str, String)], ms: u64, below: &mut dyn FnMut(usize) -> usize) -> String {
    let get = |k: &str| view.iter().find(|(n, _)| *n == k).map_or("", |(_, v)| v);
    let words: Vec<&str> = get("words").split_whitespace().collect();
    if !words.is_empty() {
        return words[below(words.len())].into();
    }
    // Without a beginning the notes about the round are lost, and nothing can be added.
    let Ok(began) = get("began").parse() else { return String::new() };
    let at = ms.saturating_sub(began) * 128 / 1000;
    format!("{:08x}", (at.min(5759) as u32) << 19 | (200 + below(112) as u32) << 10 | (300 + below(300) as u32))
}
