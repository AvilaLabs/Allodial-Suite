//! "Prove it". The text that the device shows and signs, which both programs write for themselves.

use crate::seal::{signed, Point};
use crate::tree::{is_text, text_hash};
use crate::what::What;

/// The signs a code is made of, 5 bits each. None of them looks like another.
const SIGNS: &[u8; 32] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const ABOUT_MOST: usize = 200;

/// The device shows ASCII only. What it can't show is spelled as closely as possible, and quotes are left to us.
pub fn plain(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        match c {
            '"' => out.push('\''),
            ' '..='~' => out.push(c),
            '\n' | '\t' | '\u{a0}' => out.push(' '),
            'ä' | 'æ' => out.push_str("ae"),
            'ö' | 'œ' => out.push_str("oe"),
            'ü' => out.push_str("ue"),
            'Ä' | 'Æ' => out.push_str("Ae"),
            'Ö' | 'Œ' => out.push_str("Oe"),
            'Ü' => out.push_str("Ue"),
            'ß' => out.push_str("ss"),
            'à'..='å' => out.push('a'),
            'è'..='ë' => out.push('e'),
            'ì'..='ï' => out.push('i'),
            'ò'..='õ' | 'ø' => out.push('o'),
            'ù'..='û' => out.push('u'),
            'ç' => out.push('c'),
            'ñ' => out.push('n'),
            'À'..='Å' => out.push('A'),
            'È'..='Ë' => out.push('E'),
            'Ì'..='Ï' => out.push('I'),
            'Ò'..='Õ' | 'Ø' => out.push('O'),
            'Ù'..='Û' => out.push('U'),
            'Ç' => out.push('C'),
            'Ñ' => out.push('N'),
            '‘' | '’' | '“' | '”' | '„' => out.push('\''),
            '–' | '—' => out.push('-'),
            '€' => out.push_str("EUR"),
            '…' => out.push_str("..."),
            _ if c.is_control() => {}
            _ => out.push('?'),
        }
    }
    let mut s = out.split(' ').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    s.truncate(ABOUT_MOST);
    s.trim_end().to_string()
}

/// 60 bits, as three groups of four.
pub fn code(c: &[u8; 8]) -> String {
    let n = u64::from_be_bytes(*c);
    let signs: Vec<u8> = (0..12).map(|i| SIGNS[(n >> (5 * i) & 31) as usize]).collect();
    signs.chunks(4).map(|c| String::from_utf8_lossy(c)).collect::<Vec<_>>().join("-")
}

/// The name of the one who asks is in the context, which is on the device's screen as well.
pub fn text(about: &str, c: &[u8; 8]) -> String {
    format!("Prove that it is you. About: \"{}\". Code {}", plain(about), code(c))
}

/// Whether a signature is the answer to our question, by the key we know the other one's device by.
pub fn holds(ask: &What, context: &str, owner: &Point, signature: &[u8; 64]) -> bool {
    let What::Ask { about, code } = ask else { return false };
    let t = text(about, code);
    is_text(&t) && signed(owner, &text_hash(context, &t), signature)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_device_can_show_every_question() {
        for s in ["", "  a  b ", "Grüße an \"Zoë\"\n— 5 €", "日本", &"x y".repeat(200), "sign in now", "\u{202e}abc"]
        {
            let t = text(s, &[0xff; 8]);
            assert!(is_text(&t), "{t}");
            assert_eq!(plain(&plain(s)), plain(s));
        }
        assert_eq!(plain("Grüße an \"Zoë\"\n— 5 €"), "Gruesse an 'Zoe' - 5 EUR");
        assert_eq!(code(&[0; 8]), "2222-2222-2222");
        assert_ne!(code(&[0, 0, 0, 0, 0, 0, 0, 1]), code(&[0; 8]));
    }
}
