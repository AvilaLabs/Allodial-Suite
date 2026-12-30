package org.avilalabs.allodialmessages;

import android.text.Editable;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Naming somebody with an @. In the field a name is one piece, which a backspace takes away as a whole. It is kept and sent in the engine's
 * form, a sign and eight letters for who is meant, so each reader sees the name that they know. All of this works on what stands in the
 * field, so it is the same with every keyboard.
 */
final class Mentions {
    private static final char SIGN = '\ue000';
    private static final int BYTES = 0xe100, ID = 8;
    private static final String EVERYONE = "ffffffffffffffff";

    /** A name in the field. */
    private static final class Named extends ForegroundColorSpan {
        final String id, label;

        Named(int color, String id, String label) {
            super(color);
            this.id = id;
            this.label = label;
        }
    }

    private final Talk talk;
    private final MainActivity on;
    private final EditText field;
    /** The list of those whose name begins like what was typed. */
    final ScrollView box;
    private final LinearLayout list;
    private String shown = "";

    Mentions(Talk talk, EditText field) {
        this.talk = talk;
        this.field = field;
        on = talk.on;
        list = Look.column(on);
        box = new ScrollView(on) {
            @Override protected void onMeasure(int w, int h) {
                super.onMeasure(w, MeasureSpec.makeMeasureSpec(Look.dp(on, 220), MeasureSpec.AT_MOST));
            }
        };
        box.addView(list);
        box.setBackground(Look.round(on.getColor(R.color.side), Look.dp(on, 20)));
        box.setClipToOutline(true);
        box.setVerticalScrollBarEnabled(false);
        box.setVisibility(View.GONE);
    }

    // -- what stands in the field

    /** As it is kept and sent. */
    static String coded(Editable e) {
        StringBuilder s = new StringBuilder(e);
        Named[] all = e.getSpans(0, e.length(), Named.class);
        java.util.Arrays.sort(all, (a, b) -> e.getSpanStart(b) - e.getSpanStart(a));
        for (Named x : all) s.replace(e.getSpanStart(x), e.getSpanEnd(x), code(x.id));
        return s.toString();
    }

    private static String code(String id) {
        StringBuilder s = new StringBuilder().append(SIGN);
        for (int i = 0; i < ID; i++) s.append((char) (BYTES + Integer.parseInt(id.substring(2 * i, 2 * i + 2), 16)));
        return s.toString();
    }

    /** A text as the screen has it, with the places of the names, back in the form that is sent. */
    static String coded(String words, JSONArray named) {
        StringBuilder s = new StringBuilder(words);
        for (int i = named == null ? -1 : named.length() - 1; i >= 0; i--) {
            JSONObject x = named.optJSONObject(i);
            if (x.optInt("to") <= s.length()) s.replace(x.optInt("from"), x.optInt("to"), code(x.optString("id")));
        }
        return s.toString();
    }

    /** What the field shows for a text in the form that is sent. */
    CharSequence read(String s) {
        if (s.indexOf(SIGN) < 0) return s;
        SpannableStringBuilder out = new SpannableStringBuilder();
        for (int i = 0; i < s.length(); i++) {
            if (s.charAt(i) != SIGN || i + ID >= s.length()) {
                out.append(s.charAt(i));
                continue;
            }
            StringBuilder id = new StringBuilder();
            for (int k = 1; k <= ID; k++) id.append(String.format("%02x", (s.charAt(i + k) - BYTES) & 255));
            String key = id.toString(), label = "@" + (key.equals(EVERYONE) ? "everyone" : talk.names.getOrDefault(key, "someone"));
            name(out, out.length(), key, label);
            i += ID;
        }
        return out;
    }

    private void name(SpannableStringBuilder s, int at, String id, String label) {
        s.insert(at, label);
        s.setSpan(new Named(on.getColor(R.color.accent), id, label), at, at + label.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    /** After each change. A name that lost a letter goes as a whole, and one that was written into is only letters from then on. */
    void whole(Editable e) {
        for (Named x : e.getSpans(0, e.length(), Named.class)) {
            int a = e.getSpanStart(x), b = e.getSpanEnd(x);
            if (a < 0 || e.subSequence(a, b).toString().equals(x.label)) continue;
            e.removeSpan(x);
            if (b - a < x.label.length()) e.delete(a, b);
        }
    }

    // -- the list

    /** Where the @ is that is being written after, or -1. */
    private int begun() {
        Editable e = field.getText();
        int cursor = field.getSelectionEnd();
        if (cursor < 1 || cursor != field.getSelectionStart()) return -1;
        for (int i = cursor - 1; i >= 0 && cursor - i <= 31; i--) {
            char c = e.charAt(i);
            if (c == '\n') break;
            if (c == '@') return (i == 0 || Character.isWhitespace(e.charAt(i - 1))) && e.getSpans(i, i + 1, Named.class).length == 0 ? i : -1;
        }
        return -1;
    }

    private static boolean begins(String name, String typed) {
        String n = name.toLowerCase();
        return n.startsWith(typed) || n.contains(" " + typed);
    }

    void look() {
        int at = talk.group() ? begun() : -1;
        JSONArray all = talk.info == null ? null : talk.info.optJSONArray("members");
        java.util.List<JSONObject> who = new java.util.ArrayList<>();
        boolean everyone = false;
        if (at >= 0 && all != null) {
            String typed = field.getText().subSequence(at + 1, field.getSelectionEnd()).toString().toLowerCase();
            for (int i = 0; i < all.length(); i++) {
                JSONObject m = all.optJSONObject(i);
                if (!m.optBoolean("me") && begins(m.optString("name"), typed)) who.add(m);
            }
            everyone = all.length() > 2 && begins("everyone", typed);
        }
        StringBuilder key = new StringBuilder(everyone ? "*" : "");
        for (JSONObject m : who) key.append(m.optString("id"));
        if (key.toString().equals(shown)) return;
        boolean was = !shown.isEmpty();
        shown = key.toString();
        list.removeAllViews();
        for (JSONObject m : who) GroupNew.person(list, Group.face(on, m), m.optString("name"), null, null, () -> choose(m.optString("id"), m.optString("name")));
        if (everyone) Look.line(list, R.drawable.i_chat, "everyone", null, null, () -> choose(EVERYONE, "everyone"));
        box.setVisibility(shown.isEmpty() ? View.GONE : View.VISIBLE);
        box.scrollTo(0, 0);
        if (!was && !shown.isEmpty()) Look.rise(box, 14);
    }

    private void choose(String id, String name) {
        int at = begun();
        if (at < 0) return;
        Look.tick(box);
        SpannableStringBuilder s = new SpannableStringBuilder(" ");
        name(s, 0, id, "@" + name);
        field.getText().replace(at, field.getSelectionEnd(), s);
    }
}
