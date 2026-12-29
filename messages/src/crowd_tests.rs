use super::*;

#[test]
fn a_mention_is_read_as_it_was_written() {
    let text = format!("a {} b {}{}", mention(&[0, 1, 2, 3, 4, 5, 6, 255]), mention(&EVERYONE), MENTION);
    let read = pieces(&text);
    assert_eq!(
        read,
        [("a ".into(), Some([0, 1, 2, 3, 4, 5, 6, 255])), (" b ".into(), Some(EVERYONE)), (String::new(), None)]
    );
    assert_eq!(clean(&text, true), text, "nothing takes it away");
}
