package org.avilalabs.allodialmessages;

import android.graphics.Color;
import android.icu.lang.UCharacter;
import android.icu.lang.UProperty;
import android.icu.text.BreakIterator;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.StaticLayout;
import android.text.style.UnderlineSpan;
import java.util.ArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** One message as the screen needs it. It is made away from the screen and doesn't change, except for how far it got. */
final class Note {
    static final int NOTHING = 0, WAY = 1, HOST = 2, THERE = 3;
    /** With http in front or without it. What looks like the end of a sentence isn't part of it. */
    private static final Pattern LINK = Pattern.compile("(?i)\\b(?:https?://[^\\s<>\"\\u201c\\u201d]+|www\\.[^\\s<>\"\\u201c\\u201d]+"
        + "|(?:[a-z0-9-]+\\.)+(?:com|org|net|dev|io|app|info|edu|gov|me|co|uk|de|fr|nl|ch|at|eu|ca|au)(?:/[^\\s<>\"\\u201c\\u201d]*)?)"
        + "|[\\w.+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+");

    final JSONObject e;
    final String id, kind, text, reply;
    /** What somebody wrote: all of a text, and what goes with a photo or a file, whose name is in `text`. */
    final String words;
    /** Under this one its row is found. It stays the same when a message that was written here gets its real number. */
    String key;
    final String[] marks = {"", ""};
    final boolean mine, opened, played;
    /** Who of a group wrote it: their id in it, the name we know them by, and which contact they are, or 0. */
    final String by, writer;
    final int contact;
    final long at, clock, no;
    final int effect;
    /** One to three emoji and nothing else. */
    final int emoji;
    StaticLayout layout;
    int width;
    /** From, to, from, to. */
    int[] links = {};

    Note(JSONObject e) {
        this.e = e;
        id = e.optString("id");
        opened = e.optBoolean("opened");
        key = e.optString("key", opened ? id + "o" : id);
        by = e.optString("by");
        writer = e.optString("writer");
        contact = e.optInt("contact");
        // What changed in a group, and what an admin took away, are lines that nobody wrote.
        String k = e.optString("kind"), taken = e.optString("removed_by");
        kind = k.equals("change") || !taken.isEmpty() ? "note" : k;
        text = taken.isEmpty() ? e.optString("text") : "Deleted by " + taken;
        words = kind.equals("text") ? text : kind.equals("poll") ? "Poll: " + text : e.optString("words");
        reply = e.optString("reply");
        mine = e.optBoolean("mine");
        played = e.optBoolean("played");
        at = e.optLong("at");
        clock = e.optLong("clock");
        no = e.optLong("no");
        effect = e.optInt("effect");
        JSONArray m = e.optJSONArray("marks");
        for (int i = 0; m != null && i < 2; i++) marks[i] = m.optString(i);
        // In a group there are more than two. Ours stands first, and then one of the others'.
        JSONArray reacted = e.optJSONArray("reacted");
        for (int i = 0; reacted != null && i < reacted.length(); i++) {
            JSONObject one = reacted.optJSONObject(i);
            marks[one.optBoolean("me") ? 0 : 1] = one.optString("mark");
        }
        emoji = is("text") ? emoji(text) : 0;
    }

    boolean is(String k) { return kind.equals(k); }

    boolean picture() { return is("file") && e.has("x"); }

    /** It will be here without anybody asking for it, or it is being fetched. */
    boolean coming() { return e.optBoolean("coming") || e.optBoolean("soon") && System.currentTimeMillis() / 1000 - at < 900; }

    /** Lines that nobody wrote. */
    boolean small() { return is("note") || is("taken"); }

    boolean marked() { return !marks[0].isEmpty() || !marks[1].isEmpty(); }

    boolean hidden() { return effect == Sky.HIDDEN && !played && (!mine || e.optBoolean("show")); }

    /** What it is, without what was written to it. */
    String what() { return picture() ? e.optBoolean("video") ? "Video" : "Photo" : text; }

    String said() {
        return switch (kind) {
            case "file" -> hidden() ? "Hidden message" : words.isEmpty() ? what() : words;
            case "voice" -> "Voice message";
            case "ask" -> "Check who it is: " + text;
            default -> hidden() ? "Hidden message" : text;
        };
    }

    /** It can be asked for by the screen, and by a job that does it beforehand. */
    synchronized StaticLayout lay(Ink ink, int most) {
        if (layout != null && width == most) return layout;
        String text = words;
        // One that is longer than a screen is shown in part, and a tap opens all of it.
        if (long_()) {
            int end = Math.min(text.length(), LONG), line = 0;
            for (int i = 0; i < end; i++) if (text.charAt(i) == '\n' && ++line == LINES) end = i;
            int word = text.lastIndexOf(' ', end);
            if (word > end - 40 && end < text.length()) end = word;
            if (end > 0 && Character.isHighSurrogate(text.charAt(end - 1))) end--;
            text = text.substring(0, end).stripTrailing() + "\u2026\nRead all";
        }
        CharSequence s = text;
        if (emoji == 0) {
            ArrayList<Integer> at = new ArrayList<>();
            Matcher m = LINK.matcher(text);
            while (m.find()) {
                int end = m.end();
                while (end > m.start() && ".,;:!?)'\u2019".indexOf(text.charAt(end - 1)) >= 0
                    && !(text.charAt(end - 1) == ')' && text.substring(m.start(), end).contains("("))) end--;
                at.add(m.start());
                at.add(end);
            }
            if (!at.isEmpty()) {
                SpannableString x = new SpannableString(text);
                for (int i = 0; i < at.size(); i += 2) x.setSpan(new UnderlineSpan(), at.get(i), at.get(i + 1), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                s = x;
            }
            if (long_()) {
                SpannableString x = new SpannableString(s);
                x.setSpan(new android.text.style.StyleSpan(android.graphics.Typeface.BOLD), x.length() - 8, x.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                s = x;
            }
            s = named(ink, s, text.length());
            int[] l = new int[at.size()];
            for (int i = 0; i < l.length; i++) l[i] = at.get(i);
            links = l;
        }
        StaticLayout l = Ink.lay(s, emoji > 0 ? ink.large : mine ? ink.mine : ink.theirs, most, 0);
        // Once more at its own width, since a shorter line would otherwise stand at the wrong side in a text from right to left.
        int w = Ink.wide(l);
        if (w < most) l = Ink.lay(s, l.getPaint(), w + 1, 0);
        width = most;
        return layout = l;
    }

    /** Names that were written with an @ stand out, and one's own the most. */
    private CharSequence named(Ink ink, CharSequence s, int most) {
        JSONArray all = e.optJSONArray("mentions");
        if (all == null || all.length() == 0) return s;
        SpannableString x = new SpannableString(s);
        for (int i = 0; i < all.length(); i++) {
            JSONObject one = all.optJSONObject(i);
            int from = one.optInt("from"), to = one.optInt("to");
            if (to > most || from >= to) continue;
            x.setSpan(new android.text.style.StyleSpan(android.graphics.Typeface.BOLD), from, to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            if (!mine && one.optBoolean("me")) x.setSpan(new android.text.style.ForegroundColorSpan(ink.accent), from, to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        return x;
    }

    private static final int LONG = 1100, LINES = 22;

    boolean long_() { return words.length() > LONG + 300 || words.length() > LINES && words.chars().filter(c -> c == '\n').count() > LINES + 4; }

    String link(int i) { return words.substring(links[i], links[i + 1]); }

    /** What the browser gets. */
    static String address(String link) {
        return link.contains("@") && !link.contains("/") ? "mailto:" + link : link.toLowerCase().startsWith("http") ? link : "https://" + link;
    }

    /** How many there are, up to three, or 0 if there is anything else. */
    static int emoji(String s) {
        if (s.isEmpty() || s.length() > 60) return 0;
        BreakIterator b = BreakIterator.getCharacterInstance();
        b.setText(s);
        int n = 0;
        for (int from = b.first(), to = b.next(); to != BreakIterator.DONE; from = to, to = b.next()) {
            if (s.substring(from, to).isBlank()) continue;
            int c = s.codePointAt(from);
            boolean shown = UCharacter.hasBinaryProperty(c, UProperty.EMOJI_PRESENTATION)
                || UCharacter.hasBinaryProperty(c, UProperty.EMOJI) && s.substring(from, to).indexOf(0xfe0f) >= 0;
            if (!shown || ++n > 3) return 0;
        }
        return n;
    }

    static int over(int color) { return Color.luminance(color) > .4f ? 0x22000000 : 0x33ffffff; }
}
