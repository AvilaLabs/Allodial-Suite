package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.icu.text.BreakIterator;
import android.os.SystemClock;
import android.text.InputType;
import android.text.SpannableString;
import android.view.KeyEvent;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;

/**
 * Turns what the fingers do into text in somebody's field. It knows the text before the cursor by itself, since asking the other app for it
 * takes longer than a letter may.
 */
final class Typist {
    /** Where the keys are drawn. */
    interface Face {
        /** What is offered, the shift key or the page may be another now. */
        void changed();
    }

    static final int SMALL = 0, ONCE = 1, LOCKED = 2;
    /** How much of the text before the cursor is known, at most. */
    private static final int TAIL = 400;
    private static final long TWICE = 900;

    final Core core;
    private final Context on;
    Face face = () -> { };
    /** The text itself, if the field is in the same app. Then nobody tells what changed there, and it is looked at before each touch. */
    java.util.function.Supplier<android.text.Editable> near;
    private InputConnection to;
    private EditorInfo info = new EditorInfo();

    /** The text before the cursor, without the word that is open. */
    private final StringBuilder before = new StringBuilder();
    /** The open word, as it stands in the field. */
    private String word = "";
    private boolean glided;
    /** Where the cursor has to be in the field, or -1 if that isn't known. */
    private int end = -1;
    private boolean marked;
    /** Where it was a moment ago. The other app tells about each of them later. */
    private final int[] was = new int[32];
    private final long[] when = new long[32];
    private int wasAt;

    int shift = SMALL;
    int page = Plan.LETTERS;
    /** Words are offered, corrected and glided over here. */
    boolean guess;
    /** Nothing that is written here is learned. */
    boolean secret;
    /** 0 anything, 1 the address of a page, 2 one of a person */
    int kind;
    /** It is the keyboard's own field, where nothing has to be said about that. */
    boolean quiet;
    /** A password is written here. */
    boolean password;
    private boolean number, raw;
    /** The space before the cursor was put there by the keyboard. */
    private boolean spaced;
    /** It was typed, right after a word. A mark that comes now belongs before it. */
    private boolean loose, wasLoose;
    /** A sign was written on another page. The next space leads back to the letters. */
    private boolean signed;
    private long space;
    /** What stands there since the last correction, with the space after it, and what a step back makes of it. */
    private String put, typed;

    /** Three places over the keys: the text and its number among the choices, or -1 for what was typed. */
    final String[] offer = new String[3];
    final int[] offered = new int[3];
    /** The place in the middle is what a space will put there instead of what was typed. */
    boolean auto;

    Typist(Context on, Core core) {
        this.on = on;
        this.core = core;
    }

    EditorInfo info() { return info; }

    boolean open() { return !word.isEmpty(); }

    String word() { return word; }

    boolean glides() { return guess && page == Plan.LETTERS && Set.glide(on); }

    // -- a field

    void start(InputConnection to, EditorInfo info, boolean again) {
        this.to = to;
        this.info = info;
        int type = info.inputType, sort = type & InputType.TYPE_MASK_CLASS, kinds = type & InputType.TYPE_MASK_VARIATION;
        boolean text = sort == InputType.TYPE_CLASS_TEXT;
        password = text && (kinds == InputType.TYPE_TEXT_VARIATION_PASSWORD || kinds == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            || kinds == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) || sort == InputType.TYPE_CLASS_NUMBER && kinds == InputType.TYPE_NUMBER_VARIATION_PASSWORD;
        kind = !text ? 0 : kinds == InputType.TYPE_TEXT_VARIATION_URI ? 1
            : kinds == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS || kinds == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS ? 2 : 0;
        raw = sort == 0;
        number = sort == InputType.TYPE_CLASS_NUMBER || sort == InputType.TYPE_CLASS_PHONE || sort == InputType.TYPE_CLASS_DATETIME;
        // Some fields ask for no words because they are about something else, as a search does. Only those that can't have any get none.
        guess = text && !password && kind == 0 && kinds != InputType.TYPE_TEXT_VARIATION_FILTER
            && (type & InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS) == 0;
        secret = password || (info.imeOptions & EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING) != 0;
        mode();
        core.leave();
        if (!again || page == Plan.DIGITS || number) page = number ? Plan.DIGITS : Plan.LETTERS;
        end = info.initialSelEnd;
        marked = info.initialSelStart != info.initialSelEnd;
        // The same field can begin anew with a word still open in it.
        if (to != null) to.finishComposingText();
        read(info.getInitialTextBeforeCursor(TAIL, 0));
        shift = SMALL;
        fresh();
    }

    /** After the settings were changed. */
    void mode() {
        core.mode(guess ? Set.correct(on) : -1, !secret && guess && Set.learn(on) && Store.open(on));
    }

    void leave() {
        if (open() && to != null) to.finishComposingText();
        word = "";
        core.leave();
        core.start("");
        before.setLength(0);
        put = null;
    }

    private void read(CharSequence known) {
        CharSequence t = known != null ? known : to == null ? null : to.getTextBeforeCursor(TAIL, 0);
        before.setLength(0);
        if (t != null) before.append(t);
        word = "";
        glided = spaced = loose = false;
        put = null;
        core.start(before);
    }

    /** The other app says where the cursor is. Mostly that is what this one has done a moment ago. */
    void moved(int start, int stop) {
        long now = SystemClock.uptimeMillis();
        if (end < 0) {
            end = stop;
            marked = start != stop;
            return;
        }
        if (start == stop) {
            if (stop == end) {
                marked = false;
                return;
            }
            for (int i = 0; i < was.length; i++) if (was[i] == stop && now - when[i] < 700 && when[i] > 0) return;
        }
        away(start, stop);
    }

    /** Whether everything still stands in the field as this one left it. An app can empty it, or make one sign of two. */
    void same() {
        if (near == null || to == null || quiet) return;
        android.text.Editable t = near.get();
        int a = android.text.Selection.getSelectionStart(t), b = android.text.Selection.getSelectionEnd(t);
        if (a < 0 || b < 0) return;
        int start = Math.min(a, b), stop = Math.max(a, b);
        if (start == stop ? stop == end && ends(t, stop) : marked && stop == end) {
            marked = start != stop;
            return;
        }
        away(start, stop);
    }

    /** Before `at` is what this one knows. The last of it is enough. */
    private boolean ends(CharSequence t, int at) {
        int w = word.length(), n = Math.min(before.length(), 40);
        if (at < w + n || before.length() == 0 && at > w) return false;
        for (int i = 0; i < w; i++) if (t.charAt(at - w + i) != word.charAt(i)) return false;
        for (int i = 0; i < n; i++) if (t.charAt(at - w - n + i) != before.charAt(before.length() - n + i)) return false;
        return true;
    }

    /** Somebody put the cursor elsewhere, or the app changed its text. */
    private void away(int start, int stop) {
        if (open()) to.finishComposingText();
        end = stop;
        marked = start != stop;
        read(null);
        if (shift != LOCKED) shift = SMALL;
        fresh();
    }

    private void step(int by) {
        if (end < 0) return;
        was[wasAt] = end;
        when[wasAt] = SystemClock.uptimeMillis();
        wasAt = (wasAt + 1) % was.length;
        end = Math.max(0, end + by);
    }

    /** What is offered and how the next letter looks, after anything happened. */
    private void fresh() {
        if (shift != LOCKED && !open()) shift = large() ? ONCE : SMALL;
        look();
        face.changed();
    }

    private boolean large() {
        int type = info.inputType;
        if ((type & InputType.TYPE_MASK_CLASS) != InputType.TYPE_CLASS_TEXT || !Set.caps(on)) return false;
        if ((type & InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS) != 0) return true;
        int n = before.length();
        if ((type & InputType.TYPE_TEXT_FLAG_CAP_WORDS) != 0) return n == 0 || Character.isWhitespace(before.charAt(n - 1));
        if ((type & InputType.TYPE_TEXT_FLAG_CAP_SENTENCES) == 0) return false;
        int i = n;
        while (i > 0 && "\"'“‘([".indexOf(before.charAt(i - 1)) >= 0) i--;
        int word = i;
        while (i > 0 && Character.isWhitespace(before.charAt(i - 1))) if (before.charAt(--i) == '\n') return true;
        if (i == 0) return true;
        if (i == word) return false;
        while (i > 0 && "\"'”’)]".indexOf(before.charAt(i - 1)) >= 0) i--;
        if (i == 0) return true;
        char c = before.charAt(i - 1);
        if (c == '!' || c == '?' || c == '…') return true;
        if (c != '.') return false;
        // Not after `e.g.` and the like
        int j = i - 1;
        while (j > 0 && Character.isLetter(before.charAt(j - 1))) j--;
        return !(j > 0 && before.charAt(j - 1) == '.' && i - 1 - j <= 2);
    }

    private void look() {
        offer[0] = offer[1] = offer[2] = null;
        auto = false;
        if (!guess || !Set.strip(on) && Set.correct(on) == Core.NEVER) return;
        core.look();
        String[] c = core.choices;
        if (!open()) {
            place(1, c, 0);
            place(0, c, 1);
            place(2, c, 2);
            return;
        }
        auto = core.auto;
        if (auto) {
            place(1, c, 0);
            offer[0] = word;
            offered[0] = -1;
            place(2, c, 1);
        } else {
            offer[1] = word;
            offered[1] = -1;
            place(0, c, 0);
            place(2, c, 1);
        }
    }

    private void place(int at, String[] c, int i) {
        offer[at] = i < c.length ? c[i] : null;
        offered[at] = i;
    }

    // -- text in the field

    private void known(CharSequence more) {
        before.append(more);
        if (before.length() > TAIL * 3) before.delete(0, before.length() - TAIL);
    }

    /** Shows the open word. No line under it: it is as good as written. */
    private void show(String w) {
        step(w.length() - word.length());
        word = w;
        to.setComposingText(new SpannableString(w), 1);
    }

    /** Puts this in the place of the open word. */
    private void write(String text) {
        step(text.length() - word.length());
        word = "";
        glided = false;
        to.commitText(text, 1);
        known(text);
    }

    private void cut(int n) {
        if (n <= 0) return;
        step(-n);
        to.deleteSurroundingText(n, 0);
        before.setLength(Math.max(0, before.length() - n));
    }

    // -- what the fingers do

    /** A letter key came down, in keys from the corner of the first one. It stands in the field before the finger leaves. */
    char letter(char drawn, float x, float y) {
        boolean up = shift != SMALL;
        if (to == null) return drawn;
        put = null;
        wasLoose = loose;
        loose = false;
        if (glided) {
            // The word that was glided over is done, and another one begins.
            close(" ");
            spaced = true;
        }
        if (!guess) {
            char c = up ? Character.toUpperCase(drawn) : drawn;
            write(String.valueOf(c));
            spaced = false;
            after();
            return c;
        }
        begin();
        long from = Latency.on ? System.nanoTime() : 0;
        char c = core.tap(x, y, up);
        // What the field does with it isn't counted, since in any other app that happens elsewhere.
        long done = Latency.on ? System.nanoTime() : 0;
        spaced = false;
        show(word + c);
        long shown = Latency.on ? System.nanoTime() : 0;
        after();
        if (Latency.on) Latency.thought(done - from + System.nanoTime() - shown);
        return c;
    }

    /** Whether the next letter is large too. */
    private void after() {
        if (shift == ONCE) shift = (info.inputType & InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS) != 0 && Set.caps(on) ? ONCE : SMALL;
        look();
        face.changed();
    }

    private void begin() {
        if (open()) return;
        if (marked) {
            to.commitText("", 1);
            marked = false;
        }
        core.start(before);
    }

    /** The finger stayed on a letter and chose another sign for it. */
    void instead(String s) {
        if (!guess) {
            cut(1);
            loose = wasLoose;
            sign(s);
            return;
        }
        int c = s.codePointAt(0);
        if (Character.isLetter(c)) {
            core.change(c);
            show(word.substring(0, word.length() - 1) + s);
            after();
        } else {
            takeBack();
            loose = wasLoose;
            sign(s);
        }
    }

    /** The letter that came down wasn't meant as one: the finger went on, over others. */
    void takeBack() {
        if (!open()) {
            if (!guess) cut(1);
            return;
        }
        core.back();
        show(word.substring(0, word.length() - 1));
        if (word.isEmpty()) core.start(before);
    }

    /** What the word would be if the finger stopped here. Nothing in the field changes yet. */
    boolean preview(float[] way, int n, float tall, boolean large) {
        // The word before it is over. If this were tried out in its place, what comes out of it later would be this one twice.
        if (open()) {
            to.beginBatchEdit();
            close(" ");
            to.endBatchEdit();
        }
        core.start(before);
        boolean is = core.glide(way, n, shift == LOCKED ? 2 : large ? 1 : 0, tall);
        if (is) {
            core.look();
            offer[1] = core.typed();
            place(0, core.choices, 0);
            place(2, core.choices, 1);
            auto = false;
        }
        return is;
    }

    /** The finger has gone over the letters of a word. */
    void glide(float[] way, int n, float tall, boolean large) {
        if (to == null) return;
        to.beginBatchEdit();
        put = null;
        if (open()) close(" ");
        else if (marked) begin();
        if (before.length() > 0) {
            char c = before.charAt(before.length() - 1);
            if (Character.isLetterOrDigit(c) || ".,!?;:)…".indexOf(c) >= 0) write(" ");
        }
        core.start(before);
        if (core.glide(way, n, shift == LOCKED ? 2 : large ? 1 : 0, tall)) {
            show(core.typed());
            glided = true;
            spaced = false;
        }
        to.endBatchEdit();
        after();
    }

    /** Ends the open word, corrected if it has to be, with something after it. */
    private void close(String then) {
        String was = word, now = core.finish();
        if (now.isEmpty()) now = was;
        write(now + then);
        if (!now.equals(was)) {
            put = now + then;
            typed = was + then;
        }
        core.start(before);
    }

    /** Ends it as it stands there, and forgets about it: it is a piece of an address or a code. */
    private void leaveIt() {
        if (!open()) return;
        to.finishComposingText();
        known(word);
        word = "";
        glided = false;
        core.start(before);
    }

    /** `now` is when the finger was there, which may be earlier than this if the phone is busy. */
    void space(long now) {
        if (to == null) return;
        boolean soon = now - space < TWICE;
        space = now;
        to.beginBatchEdit();
        if (open()) {
            close(" ");
        } else {
            put = null;
            int n = before.length();
            char last = n > 0 ? before.charAt(n - 1) : 0, over = n > 1 ? before.charAt(n - 2) : 0;
            if (spaced) {
                // There is one already, from the keyboard itself.
            } else if (guess && soon && last == ' ' && (Character.isLetterOrDigit(over) || "\"')”’".indexOf(over) >= 0) && Set.period(on)) {
                cut(1);
                write(". ");
                space = 0;
            } else {
                write(" ");
            }
        }
        spaced = false;
        int m = before.length();
        loose = guess && m > 1 && before.charAt(m - 1) == ' ' && Character.isLetter(before.charAt(m - 2));
        if (signed && page != Plan.DIGITS) {
            page = Plan.LETTERS;
            signed = false;
        }
        to.endBatchEdit();
        fresh();
    }

    /** Any sign that isn't a letter: a mark, a digit, an emoji. */
    void sign(String s) {
        if (to == null) return;
        int c = s.codePointAt(0);
        boolean ends = ".,!?;:)…".contains(s);
        to.beginBatchEdit();
        put = null;
        if (guess && (c == '\'' || c == '’') && open() && !glided) {
            // It can be the middle of a word.
            core.put('\'');
            show(word + s);
            if (page != Plan.DIGITS) page = Plan.LETTERS;
            to.endBatchEdit();
            loose = false;
            after();
            return;
        }
        if (open()) {
            if (Character.isLetterOrDigit(c) || "@/\\_#&=+~<>|*^%".contains(s)) leaveIt();
            else if (glided || ends || c > 0x2000 || "\"'”)]}-".contains(s)) close("");
            else leaveIt();
            if (put != null) {
                put += s;
                typed += s;
            }
        } else if (marked) {
            to.commitText("", 1);
            marked = false;
        }
        // Not a colon after a space that was typed: that could be the eyes of a smile.
        if (spaced && ends || loose && ".,!?".contains(s) && before.length() > 0 && before.charAt(before.length() - 1) == ' ') {
            cut(1);
            write(s + " ");
            spaced = true;
        } else {
            write(s);
            spaced = false;
        }
        loose = false;
        core.start(before);
        signed = page == Plan.SIGNS || page == Plan.MORE;
        if (signed && c == '\'') page = Plan.LETTERS;
        to.endBatchEdit();
        fresh();
    }

    /** One of the three places over the keys. */
    void pick(int at) {
        if (to == null || offer[at] == null) return;
        to.beginBatchEdit();
        put = null;
        if (marked) begin();
        if (!open() && before.length() > 0 && !Character.isWhitespace(before.charAt(before.length() - 1))
            && ".,!?;:".indexOf(before.charAt(before.length() - 1)) >= 0) write(" ");
        write(core.pick(offered[at]) + " ");
        core.start(before);
        spaced = true;
        loose = false;
        space = 0;
        to.endBatchEdit();
        fresh();
    }

    /** One step back. `many` is how many came before while the finger stayed there. False if there is nothing more. */
    boolean back(int many) {
        if (to == null) return false;
        if (put != null && many == 0) {
            String[] u = core.unwanted();
            if (u != null) {
                to.beginBatchEdit();
                String text = typed;
                cut(put.length());
                write(text);
                put = null;
                core.start(before);
                to.endBatchEdit();
                fresh();
                return true;
            }
        }
        put = null;
        spaced = loose = false;
        if (marked) {
            to.commitText("", 1);
            marked = false;
            read(null);
            fresh();
            return true;
        }
        if (open()) {
            if (glided || many > 18) {
                show("");
                glided = false;
                core.start(before);
            } else {
                core.back();
                show(word.substring(0, word.offsetByCodePoints(word.length(), -1)));
                if (word.isEmpty()) core.start(before);
            }
            fresh();
            return true;
        }
        if (before.length() == 0 && end != 0) read(null);
        if (raw || before.length() == 0) {
            if (end == 0 && !raw) return false;
            key(KeyEvent.KEYCODE_DEL);
            step(-1);
            return true;
        }
        to.beginBatchEdit();
        cut(many > 18 ? lastWord() : lastSign());
        if (many == 0) again();
        else core.start(before);
        to.endBatchEdit();
        fresh();
        return true;
    }

    /** How long the last sign is, for whoever looks at it: an emoji can have many parts. */
    private int lastSign() {
        int n = before.length(), from = Math.max(0, n - 40);
        BreakIterator b = BreakIterator.getCharacterInstance();
        b.setText(before.substring(from));
        b.last();
        int p = b.previous();
        return p == BreakIterator.DONE ? 1 : n - from - p;
    }

    private int lastWord() {
        int i = before.length();
        while (i > 0 && Character.isWhitespace(before.charAt(i - 1))) i--;
        while (i > 0 && !Character.isWhitespace(before.charAt(i - 1))) i--;
        return before.length() - i;
    }

    /** The cursor is at the end of a word that was written before. It is open again, so that it can be corrected as a whole. */
    private void again() {
        int n = before.length(), i = n;
        while (i > 0 && (Character.isLetter(before.charAt(i - 1)) || before.charAt(i - 1) == '\'')) i--;
        boolean own = i == 0 || Character.isWhitespace(before.charAt(i - 1)) || "\"“‘(-".indexOf(before.charAt(i - 1)) >= 0;
        if (!guess || i == n || n - i > 30 || !own || end < 0 || !Character.isLetter(before.charAt(i))) {
            core.start(before);
            return;
        }
        CharSequence next = to.getTextAfterCursor(1, 0);
        if (next != null && next.length() > 0 && Character.isLetterOrDigit(next.charAt(0))) {
            core.start(before);
            return;
        }
        word = before.substring(i);
        before.setLength(i);
        to.setComposingRegion(end - word.length(), end);
        core.start(before);
        core.resume(word);
    }

    /** Moves the cursor by so many signs. */
    void go(int by) {
        if (to == null) return;
        put = null;
        spaced = false;
        leaveIt();
        CharSequence next = by > 0 ? to.getTextAfterCursor(40, 0) : null;
        if (end < 0 || by > 0 && next == null) {
            for (int i = 0; i < Math.abs(by); i++) key(by > 0 ? KeyEvent.KEYCODE_DPAD_RIGHT : KeyEvent.KEYCODE_DPAD_LEFT);
            return;
        }
        BreakIterator b = BreakIterator.getCharacterInstance();
        int n = 0;
        if (by > 0) {
            b.setText(next.toString());
            for (int i = 0; i < by; i++) {
                int p = b.next();
                if (p == BreakIterator.DONE) break;
                n = p;
            }
            known(next.subSequence(0, n));
        } else {
            for (int i = 0; i < -by && before.length() > 0; i++) {
                int l = lastSign();
                before.setLength(before.length() - l);
                n -= l;
            }
        }
        if (n == 0) return;
        step(n);
        to.setSelection(end, end);
    }

    /** The cursor stays where it is now. */
    void stay() {
        // A word that stayed open in the field would be replaced by whatever is written next.
        leaveIt();
        read(null);
        fresh();
    }

    void enter() {
        if (to == null) return;
        int action = info.imeOptions & EditorInfo.IME_MASK_ACTION;
        boolean line = (info.imeOptions & EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0 || action == EditorInfo.IME_ACTION_NONE
            || action == EditorInfo.IME_ACTION_UNSPECIFIED;
        to.beginBatchEdit();
        if (open()) close("");
        put = null;
        spaced = signed = false;
        to.endBatchEdit();
        if (info.actionLabel != null && info.actionId != 0) to.performEditorAction(info.actionId);
        else if (!line) to.performEditorAction(action);
        else if (raw) key(KeyEvent.KEYCODE_ENTER);
        else write("\n");
        if (page != Plan.DIGITS) page = Plan.LETTERS;
        core.start(before);
        fresh();
    }

    void shift(int s) {
        shift = s;
        face.changed();
    }

    void turn(int page) {
        this.page = page;
        signed = false;
        face.changed();
    }

    private void key(int code) {
        long now = SystemClock.uptimeMillis();
        int flags = KeyEvent.FLAG_SOFT_KEYBOARD | KeyEvent.FLAG_KEEP_TOUCH_MODE;
        to.sendKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0, 0, -1, 0, flags));
        to.sendKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0, 0, -1, 0, flags));
    }
}
