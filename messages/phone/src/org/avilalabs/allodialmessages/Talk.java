package org.avilalabs.allodialmessages;

import android.content.Intent;
import android.text.Editable;
import android.text.TextWatcher;
import android.text.format.DateFormat;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/** A conversation. */
final class Talk extends Page {
    static final int SLAM = 1, LOUD = 2, GENTLE = 3, HIDDEN = 4, BALLOONS = 5, CONFETTI = 6;
    private static final String[] EFFECTS = {"Slam", "Loud", "Gentle", "Hidden until tapped", "Balloons", "Confetti"};
    private static final int[] TIMES = {0, 60, 3600, 86400, 604800};
    private static final String[] TIME_NAMES = {"Off", "1 minute", "1 hour", "1 day", "1 week"};
    /** How many are shown at first. */
    private static final int MANY = 80;

    /** What was written and not sent, as long as the app runs. */
    static final Map<Integer, String> UNSENT = new HashMap<>();

    final int n;
    private final Map<String, Line> lines = new HashMap<>();
    private LinearLayout rows, quote;
    private ScrollView scroll;
    private EditText write;
    private TextView name, under, send, bar;
    private Sky sky;
    private JSONObject person = new JSONObject();
    private String reply = "", last = "";
    private int gone, most = MANY;
    private boolean first = true, asking, again;

    Talk(MainActivity on, int n) {
        super(on);
        this.n = n;
        gone = on.getPreferences(0).getInt("gone" + n, 0);
    }

    /** Kept, since somebody who turned it on doesn't look every time whether it still is. */
    static void keepTime(MainActivity on, int n, int seconds) {
        on.getPreferences(0).edit().putInt("gone" + n, seconds).apply();
    }

    @Override View make() {
        FrameLayout all = new FrameLayout(on);
        LinearLayout c = Look.column(on);
        LinearLayout top = Look.row(on);
        top.setPadding(Look.dp(on, 8), Look.dp(on, 6), Look.dp(on, 8), Look.dp(on, 6));
        Look.add(top, Look.pill(on, Look.PLAIN, "Back", on::pop), 0, LayoutParams.WRAP_CONTENT, 0);
        LinearLayout who = Look.column(on);
        name = Look.weight(Look.text(on, "", 17, R.color.ink), 550);
        under = Look.text(on, "", 12.5f, R.color.dim);
        for (TextView t : new TextView[] {name, under}) {
            t.setGravity(Gravity.CENTER);
            t.setSingleLine();
            t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            Look.add(who, t, 0);
        }
        Look.press(who, Look.round(0, Look.dp(on, 16)), Look.dp(on, 16), () -> on.push(new Person(on, n)));
        Look.add(top, who, 0, 0, 1);
        Look.add(top, Look.pill(on, Look.PLAIN, "Prove it", this::ask), 0, LayoutParams.WRAP_CONTENT, 0);
        c.addView(top);
        View l = new View(on);
        l.setBackgroundColor(on.getColor(R.color.line));
        c.addView(l, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(on, 1)));
        bar = Look.text(on, "", 14, R.color.red);
        bar.setGravity(Gravity.CENTER);
        bar.setPadding(Look.dp(on, 16), Look.dp(on, 8), Look.dp(on, 16), Look.dp(on, 8));
        bar.setVisibility(View.GONE);
        c.addView(bar);
        rows = Look.column(on);
        rows.setGravity(Gravity.BOTTOM);
        rows.setClipChildren(false);
        rows.setClipToPadding(false);
        rows.setPadding(Look.dp(on, 12), Look.dp(on, 14), Look.dp(on, 12), Look.dp(on, 10));
        scroll = Look.scroll(rows);
        // When the keyboard comes up, the end stays in sight.
        scroll.addOnLayoutChangeListener((v, a, t, r, b, oa, ot, or, ob) -> {
            if (b - t < ob - ot && rows.getHeight() - scroll.getScrollY() - (ob - ot) < Look.dp(on, 80)) scroll.post(this::end);
        });
        c.addView(scroll, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        quote = Look.row(on);
        quote.setPadding(Look.dp(on, 20), Look.dp(on, 6), Look.dp(on, 8), 0);
        quote.setVisibility(View.GONE);
        c.addView(quote);
        c.addView(foot());
        all.addView(c);
        sky = new Sky(on);
        all.addView(sky);
        return all;
    }

    private View foot() {
        LinearLayout f = Look.row(on);
        f.setGravity(Gravity.BOTTOM);
        f.setPadding(Look.dp(on, 10), Look.dp(on, 6), Look.dp(on, 10), Look.dp(on, 10));
        TextView plus = Look.pill(on, Look.SOFT, "+", this::more);
        plus.setTextSize(22);
        plus.setPadding(0, 0, 0, Look.dp(on, 2));
        plus.setContentDescription("Pictures, files, games and more");
        f.addView(plus, new LinearLayout.LayoutParams(Look.dp(on, 46), Look.dp(on, 48)));
        write = Look.field(on, "Message", false);
        write.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        write.setInputType(write.getInputType() | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        write.setMaxLines(6); // the line above forgets it
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        w.setMargins(Look.dp(on, 8), 0, Look.dp(on, 8), 0);
        f.addView(write, w);
        send = Look.pill(on, Look.FULL, "\u2191", () -> send(0));
        send.setTextSize(20);
        send.setTextColor(on.getColor(R.color.on_accent));
        Look.press(send, Look.round(on.getColor(R.color.accent), Look.dp(on, 24)), Look.dp(on, 24), () -> send(0));
        send.setPadding(0, 0, 0, 0);
        send.setContentDescription("Send. Hold for effects");
        send.setOnLongClickListener(v -> {
            effects();
            return true;
        });
        f.addView(send, new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        write.setText(UNSENT.getOrDefault(n, ""));
        write.setSelection(write.length());
        ready(write.length() > 0);
        write.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable e) {
                ready(e.toString().trim().length() > 0);
                UNSENT.put(n, e.toString());
            }
        });
        return f;
    }

    private void ready(boolean yes) {
        if (send.isEnabled() == yes && send.getAlpha() == (yes ? 1 : .35f)) return;
        send.setEnabled(yes);
        send.animate().alpha(yes ? 1 : .35f).setDuration(Look.moves() ? 120 : 0);
    }

    // -- what came

    @Override void update(JSONObject s) {
        JSONObject p = Person.find(s, n);
        if (p == null) return;
        person = p;
        name.setText(People.name(p));
        under.setText(gone > 0 ? People.standing(p) + ". New messages disappear" : People.standing(p));
        String st = p.optString("standing");
        String trouble = !s.optBoolean("online") && !s.optString("trouble").equals("not connected yet") ? "No connection to the host. Nothing goes out."
            : st.equals("copied") ? "Somebody else writes with your key. Tap the name." : p.optBoolean("second") && !p.optBoolean("compared")
            && !p.optBoolean("met") ? "Two people answered your invitation. Tap the name." : "";
        bar.setText(trouble);
        bar.setVisibility(trouble.isEmpty() ? View.GONE : View.VISIBLE);
        if (asking) {
            again = true;
            return;
        }
        asking = true;
        on.act(() -> {
            try {
                return Core.json("talk", n);
            } catch (Core.Problem e) {
                return new JSONObject();
            }
        }, t -> {
            asking = false;
            if (t.has("entries")) lay(t.optJSONArray("entries"));
            if (person.optInt("unread") > 0) on.command("looked", n);
            if (again) {
                again = false;
                update(on.state());
            }
        });
    }

    private void lay(JSONArray all) {
        boolean low = first || rows.getHeight() - scroll.getScrollY() - scroll.getHeight() < Look.dp(on, 120);
        int from = Math.max(0, all.length() - most);
        Set<String> now = new HashSet<>();
        String lastMine = "";
        for (int i = from; i < all.length(); i++) {
            JSONObject e = all.optJSONObject(i);
            now.add(e.optString("id") + e.optBoolean("opened"));
            if (e.optBoolean("mine") && !e.optString("kind").equals("note")) lastMine = e.optString("id");
        }
        for (var it = lines.entrySet().iterator(); it.hasNext();) {
            var x = it.next();
            if (now.contains(x.getKey())) continue;
            rows.removeView(x.getValue());
            it.remove();
        }
        View earlier = rows.findViewWithTag("earlier");
        if (from > 0 && earlier == null) {
            TextView t = Look.pill(on, Look.PLAIN, "Show earlier ones", () -> {
                most += 200;
                update(on.state());
            });
            t.setTag("earlier");
            rows.addView(t, 0);
        } else if (from == 0 && earlier != null) rows.removeView(earlier);
        int at = from > 0 ? 1 : 0;
        JSONObject before = null;
        Line newest = null;
        for (int i = from; i < all.length(); i++) {
            JSONObject e = all.optJSONObject(i);
            String key = e.optString("id") + e.optBoolean("opened");
            Line l = lines.get(key);
            boolean fresh = l == null;
            if (fresh) {
                l = new Line(this);
                lines.put(key, l);
                rows.addView(l, at);
                if (i == all.length() - 1) newest = l;
            } else if (rows.getChildAt(at) != l) {
                rows.removeView(l);
                rows.addView(l, at);
            }
            l.show(e, before, e.optString("id").equals(lastMine));
            before = e;
            at++;
        }
        String end = all.length() == 0 ? "" : all.optJSONObject(all.length() - 1).optString("id");
        if (!end.equals(last)) {
            last = end;
            if (low || (newest != null && newest.mine())) scroll.post(this::end);
            // One that came while nobody looked plays now.
            if (newest != null && (!first || !newest.mine() && newest.effect() > 0 && person.optInt("unread") > 0)) newest.enter();
        }
        first = false;
    }

    private void end() {
        int to = Math.max(0, rows.getHeight() - scroll.getHeight());
        if (Look.moves() && to - scroll.getScrollY() < scroll.getHeight()) scroll.smoothScrollTo(0, to);
        else scroll.scrollTo(0, to);
    }

    Sky sky() { return sky; }

    /** What we call the other one. */
    String who() { return People.name(person); }

    void shake(View from) {
        // Those above give way for a moment.
        for (int i = rows.getChildCount() - 1, k = 0; i >= 0 && k < 8; i--) {
            View v = rows.getChildAt(i);
            if (v == from) continue;
            k++;
            float by = Look.dp(on, 7) / (float) k;
            v.animate().translationY(-by).setDuration(60).setStartDelay(150).withEndAction(() ->
                v.animate().translationY(0).setStartDelay(0).setDuration(160).setInterpolator(Look.EASE));
        }
    }

    // -- writing

    private void send(int effect) {
        String text = write.getText().toString().trim();
        if (text.isEmpty()) return;
        String to = reply;
        write.setText("");
        answer("", "");
        on.act(() -> {
            try {
                return Core.run("write", n, text, to, effect, gone);
            } catch (Core.Problem e) {
                // It isn't lost. If something else was begun by now, that stays in front.
                on.main.post(() -> {
                    String now = write.getText().toString();
                    write.setText(now.isEmpty() ? text : now + "\n" + text);
                    write.setSelection(write.length());
                });
                throw e;
            }
        }, r -> { });
    }

    void answer(String id, String words) {
        reply = id;
        quote.removeAllViews();
        quote.setVisibility(id.isEmpty() ? View.GONE : View.VISIBLE);
        if (id.isEmpty()) return;
        TextView t = Look.text(on, words, 14, R.color.mid);
        t.setSingleLine();
        t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        Look.add(quote, t, 0, 0, 1);
        Look.add(quote, Look.pill(on, Look.PLAIN, "Don't reply", () -> answer("", "")), 0, LayoutParams.WRAP_CONTENT, 0);
        Look.rise(quote, 8);
        write.requestFocus();
        on.getSystemService(android.view.inputmethod.InputMethodManager.class).showSoftInput(write, 0);
    }

    private void effects() {
        if (write.getText().toString().trim().isEmpty()) return;
        Sheet s = new Sheet(on, "Send with an effect");
        for (int i = 0; i < EFFECTS.length; i++) {
            int k = i + 1;
            s.line(EFFECTS[i], () -> send(k));
        }
    }

    private void more() {
        Sheet s = new Sheet(on, null);
        s.line("Picture", () -> on.pick(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
            .addCategory(Intent.CATEGORY_OPENABLE), u -> Pictures.send(on, n, u, how())));
        s.line("File", () -> on.pick(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),
            u -> Pictures.sendFile(on, n, u, how())));
        s.line("Game", () -> new GameSheet(this));
        s.line("Ask them to prove it", this::ask);
        s.line("Let new messages disappear", this::times);
    }

    /** What goes with a file: the message it answers and when it disappears. */
    private Object[] how() {
        String to = reply;
        answer("", "");
        return new Object[] {to, 0, gone};
    }

    private void times() {
        Sheet s = new Sheet(on, "New messages disappear after");
        Look.add(s.in, Look.text(on, "Both apps delete them this long after they arrived. That tidies up. It doesn't stop anybody from keeping them, "
            + "with a picture of the screen or another program.", 14, R.color.dim), 8);
        for (int i = 0; i < TIMES.length; i++) {
            int t = TIMES[i];
            s.line(TIME_NAMES[i] + (t == gone ? "  \u2713" : ""), () -> {
                gone = t;
                keepTime(on, n, t);
                update(on.state());
            });
        }
    }

    private void ask() {
        Sheet s = new Sheet(on, "Prove it");
        Look.add(s.in, Look.text(on, "Their device will show your question, and they approve it there. Somebody who only has their phone or "
            + "copies their voice can't.", 15, R.color.mid), 8);
        EditText e = Look.add(s.in, Look.field(on, "What is it about?", false), 16);
        TextView t = Look.add(s.in, Look.text(on, "", 14, R.color.dim), 8);
        e.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence x, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence x, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable x) {
                String now = x.toString();
                on.act(() -> Core.json("plain", now), r -> t.setText(r.optString("text").equals(now.trim()) ? ""
                    : "The device can only show it like this: " + r.optString("text")));
            }
        });
        Look.add(s.in, Look.pill(on, Look.FULL, "Ask", () -> on.act(() -> Core.json("ask", n, e.getText()), r -> s.close())), 16);
    }

    // -- times

    static String when(MainActivity on, long at) {
        Date d = new Date(at * 1000);
        if (DateUtils.isToday(at * 1000)) return DateFormat.getTimeFormat(on).format(d);
        if (DateUtils.isToday(at * 1000 + DateUtils.DAY_IN_MILLIS)) return "Yesterday";
        return DateUtils.formatDateTime(on, at * 1000, DateUtils.FORMAT_SHOW_DATE | DateUtils.FORMAT_ABBREV_MONTH);
    }

    static String clock(MainActivity on, long at) { return DateFormat.getTimeFormat(on).format(new Date(at * 1000)); }

    static String full(MainActivity on, long at) {
        String time = clock(on, at);
        return DateUtils.isToday(at * 1000) ? "Today " + time : when(on, at) + " " + time;
    }
}
