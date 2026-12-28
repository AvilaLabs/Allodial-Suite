//! Four in a row, seven columns and six rows.

pub const COLUMNS: usize = 7;
pub const ROWS: usize = 6;

#[derive(Clone, Default, Debug, PartialEq, Eq)]
pub struct Four {
    /// The columns, in the order they were played.
    pub moves: Vec<u8>,
}

impl Four {
    /// 0 for empty, 1 for the one who began, 2 for the other. Row 0 is at the bottom.
    pub fn board(&self) -> [[u8; COLUMNS]; ROWS] {
        let mut b = [[0; COLUMNS]; ROWS];
        for (i, c) in self.moves.iter().enumerate() {
            let row = b.iter_mut().find(|r| r[usize::from(*c)] == 0).expect("only moves that fit are in here");
            row[usize::from(*c)] = 1 + (i % 2) as u8;
        }
        b
    }

    /// The four that won.
    pub fn won(&self) -> Option<[(usize, usize); 4]> {
        let b = self.board();
        for r in 0..ROWS {
            for c in 0..COLUMNS {
                for (dr, dc) in [(0i32, 1i32), (1, 0), (1, 1), (1, -1)] {
                    let line: [(i32, i32); 4] =
                        std::array::from_fn(|i| (r as i32 + dr * i as i32, c as i32 + dc * i as i32));
                    let at = |(r, c): (i32, i32)| {
                        b.get(usize::try_from(r).ok()?)?.get(usize::try_from(c).ok()?).copied().filter(|v| *v > 0)
                    };
                    if at(line[0]).is_some() && line.iter().all(|p| at(*p) == at(line[0])) {
                        return Some(line.map(|(r, c)| (r as usize, c as usize)));
                    }
                }
            }
        }
        None
    }

    pub fn over(&self) -> bool {
        self.won().is_some() || self.moves.len() == COLUMNS * ROWS
    }

    /// `first` says whether it is the one who began who plays. False if the rules don't allow it.
    pub fn play(&mut self, first: bool, number: u8, column: u8) -> bool {
        let fits = usize::from(number) == self.moves.len()
            && first == self.moves.len().is_multiple_of(2)
            && usize::from(column) < COLUMNS
            && self.moves.iter().filter(|c| **c == column).count() < ROWS
            && !self.over();
        if fits {
            self.moves.push(column);
        }
        fits
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn played(columns: &[u8]) -> Four {
        let mut f = Four::default();
        for (i, c) in columns.iter().enumerate() {
            assert!(f.play(i % 2 == 0, i as u8, *c), "{i}");
        }
        f
    }

    #[test]
    fn rules() {
        assert!(played(&[0, 1, 0, 1, 0, 1, 0]).won().is_some());
        assert!(played(&[0, 0, 1, 1, 2, 2, 3]).won().is_some());
        assert!(played(&[0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]).won().is_some());
        assert!(played(&[6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]).won().is_some());
        let mut f = played(&[0, 1, 0, 1, 0, 1]);
        assert!(!f.play(false, 6, 0) && !f.play(true, 5, 0) && !f.play(true, 7, 0) && !f.play(true, 6, 7));
        assert!(f.play(true, 6, 0) && f.over() && !f.play(false, 7, 1));
        let mut f = played(&[0, 0, 0, 0, 0, 0]);
        assert!(!f.play(true, 6, 0) && f.won().is_none());
    }
}
