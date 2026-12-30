package org.avilalabs.allodialkeyboard;

import java.util.ArrayList;
import java.util.List;

/** Which keys there are and where, for each page. Lengths are in keys: ten of them make the width, and a row is one high. */
final class Plan {
    static final int LETTERS = 0, SIGNS = 1, MORE = 2, DIGITS = 3;

    /** What isn't a sign has a number below 0. */
    static final int SHIFT = -1, DELETE = -2, ENTER = -3, TO_SIGNS = -4, TO_MORE = -5, TO_LETTERS = -6, TO_EMOJI = -7, HAND = -8, SETTINGS = -9,
        TO_DIGITS = -10, PHONES = -11;

    static final class Key {
        final int code;
        final float x, y, w;
        /** What a long press offers, the first right over the key. */
        final int[] more;
        /** On the key itself, or null if it has a drawing. */
        final String label;
        /** The small sign in the corner, or null. */
        final String hint;
        /** Part of what is written, and not of how. */
        final boolean plain;
        float left, top, right, bottom;

        Key(int code, float x, float y, float w, int[] more, String label, String hint) {
            this.code = code;
            this.x = x;
            this.y = y;
            this.w = w;
            this.more = more;
            this.label = label;
            this.hint = hint;
            plain = code > ' ';
        }

        boolean letter() { return code >= 'a' && code <= 'z'; }
    }

    final int page;
    final List<Key> keys = new ArrayList<>();
    /** The row of digits over the letters counts as row -1. */
    final boolean digits;
    final int rows;
    private final boolean phones;
    /** The sign of money that is at hand. The others are behind it. */
    private final char money;

    /** The sign for sats. Our letters have a drawing of their own for it, and other apps show a circled S. */
    static final char SATS = 'Ⓢ';

    private static final String[] ROWS = {"qwertyuiop", "asdfghjkl", "zxcvbnm"};
    /** The signs that lie at the same places on the next page. Where the first one of money is, the chosen one is put. */
    private static final String[] UNDER = {"1234567890", "@#₿_&-+()", "*\"':;!?"};
    private static final String[] ONE = {"1234567890", "@#₿_&-+()/", "*\"':;!?"}, TWO = {"~`|•√π÷×§^", "£Ⓢ¢€¥°={}\\", "%©®™✓[]"};

    Plan(int page, boolean digits, int kind) { this(page, digits, kind, false, '₿'); }

    /** `kind` is what the field is for: 0 anything, 1 an address of a page, 2 one of a person. `phones` adds the way to the phone's own keyboard. */
    Plan(int page, boolean digits, int kind, boolean phones, char money) {
        this.page = page;
        this.phones = phones;
        this.money = money;
        this.digits = digits && page == LETTERS;
        rows = this.digits ? 5 : 4;
        switch (page) {
            case LETTERS -> letters(kind);
            case DIGITS -> digits();
            default -> signs(page == SIGNS ? ONE : TWO);
        }
    }

    private void add(int code, float x, float y, float w, String more, String label, String hint) {
        keys.add(new Key(code, x, y, w, more.codePoints().toArray(), label, hint));
    }

    private void letters(int kind) {
        if (digits) for (int i = 0; i < 10; i++) sign("1234567890".charAt(i), i, -1);
        for (int r = 0; r < 3; r++) {
            float left = r == 0 ? 0 : r == 1 ? .5f : 1.5f;
            for (int i = 0; i < ROWS[r].length(); i++) {
                char c = ROWS[r].charAt(i);
                String under = digits && r == 0 ? "" : String.valueOf(is(UNDER[r].charAt(i)));
                add(c, left + i, r, 1, under + accents(c), String.valueOf(c), under.isEmpty() ? null : under);
            }
        }
        add(SHIFT, 0, 2, 1.5f, "", null, null);
        add(DELETE, 8.5f, 2, 1.5f, "", null, null);
        bottom(TO_SIGNS, "?123", kind == 1 ? '/' : kind == 2 ? '@' : ',', true);
    }

    private void bottom(int to, String label, char left, boolean emoji) {
        add(to, 0, 3, 1.5f, "", label, null);
        keys.add(new Key(left, 1.5f, 3, 1, phones ? new int[] {left == ',' ? '/' : ',', PHONES, HAND, SETTINGS}
            : new int[] {left == ',' ? '/' : ',', HAND, SETTINGS}, String.valueOf(left), null));
        if (emoji) add(TO_EMOJI, 2.5f, 3, 1, "", null, null);
        else add(TO_DIGITS, 2.5f, 3, 1, "", "12\n34", null);
        add(' ', 3.5f, 3, 4, "", "", null);
        add('.', 7.5f, 3, 1, "?!,:;'\"-…", ".", null);
        add(ENTER, 8.5f, 3, 1.5f, "", null, null);
    }

    private char is(char c) { return c == '₿' ? money : c; }

    private void sign(char c, float x, float y) {
        // On the next page, the same sign has nothing behind it.
        String more = c == money && page == SIGNS ? "₿$€£¥Ⓢ¢₹₩".replace(String.valueOf(c), "") : around(c);
        add(c, x, y, 1, more, String.valueOf(c), null);
    }

    private void signs(String[] rows) {
        for (int r = 0; r < 3; r++) for (int i = 0; i < rows[r].length(); i++) sign(is(rows[r].charAt(i)), i + (r == 2 ? 1.5f : 0), r);
        add(page == SIGNS ? TO_MORE : TO_SIGNS, 0, 2, 1.5f, "", page == SIGNS ? "=\\<" : "?123", null);
        add(DELETE, 8.5f, 2, 1.5f, "", null, null);
        bottom(TO_LETTERS, "ABC", page == SIGNS ? ',' : '<', false);
        if (page == MORE) {
            keys.removeIf(k -> k.code == '.');
            add('>', 7.5f, 3, 1, "≥»›", ">", null);
        }
    }

    private void digits() {
        String[] rows = {"123", "456", "789", "*0#"}, left = {"+", "-", "/", ","};
        for (int r = 0; r < 4; r++) {
            add(left[r].charAt(0), 0, r, 1.6f, "", left[r], null);
            for (int i = 0; i < 3; i++) {
                char c = rows[r].charAt(i);
                add(c, 1.6f + i * 2.2f, r, 2.2f, c == '0' ? "+" : "", String.valueOf(c), null);
            }
        }
        add('.', 8.2f, 0, 1.8f, ",:", ".", null);
        add(DELETE, 8.2f, 1, 1.8f, "", null, null);
        add(TO_LETTERS, 8.2f, 2, 1.8f, "", "ABC", null);
        add(ENTER, 8.2f, 3, 1.8f, "", null, null);
    }

    private static String accents(char c) {
        return switch (c) {
            case 'a' -> "àáâäãåāæ";
            case 'c' -> "çćč";
            case 'e' -> "éèêëēęė";
            case 'i' -> "íìîïīį";
            case 'l' -> "ł";
            case 'n' -> "ñń";
            case 'o' -> "óòôöõøōœ";
            case 's' -> "ßśš";
            case 'u' -> "úùûüū";
            case 'y' -> "ýÿ";
            case 'z' -> "žźż";
            default -> "";
        };
    }

    private static String around(char c) {
        return switch (c) {
            case '1' -> "¹½⅓¼⅛";
            case '2' -> "²⅔";
            case '3' -> "³¾⅜";
            case '4' -> "⁴";
            case '5' -> "⅝";
            case '7' -> "⅞";
            case '0' -> "ⁿ∅";
            case '#' -> "№";
            case '-' -> "–—·";
            case '+' -> "±";
            case '(' -> "[{<";
            case ')' -> "]}>";
            case '*' -> "†‡★";
            case '"' -> "“”„«»";
            case '\'' -> "‘’‚‹›";
            case '!' -> "¡";
            case '?' -> "¿‽";
            case '%' -> "‰";
            case '=' -> "≠≈∞";
            case '<' -> "≤«‹";
            case '•' -> "♪♥♠♦♣";
            case '^' -> "↑↓←→";
            case 'π' -> "∆";
            case '°' -> "′″";
            case '&' -> "§";
            case '/' -> "\\";
            default -> "";
        };
    }
}
