package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Who should be in a new group, or who is to be added to one. */
final class GroupNew extends Page {
    static final String SERVER = "A group can have 50 people. All of them have to use the same server as you.";

    /** The group they are added to, or 0 for a new one. */
    private final int to;
    private final java.util.Set<Integer> there;
    private final Map<Integer, JSONObject> chosen = new LinkedHashMap<>();
    private final Map<Integer, Row> rows = new LinkedHashMap<>();
    private EditText search;
    private LinearLayout list, picked;
    private HorizontalScrollView strip;
    private TextView next, none;
    private String shown = "";

    GroupNew(MainActivity on) { this(on, 0, new java.util.HashSet<>()); }

    GroupNew(MainActivity on, int to, java.util.Set<Integer> there) {
        super(on);
        this.to = to;
        this.there = there;
    }

    private record Row(View view, Check check) { }

    @Override String tag() { return to == 0 ? "new-group" : null; }

    @Override View make() {
        LinearLayout c = plain(to == 0 ? "Who should be in it?" : "Add people");
        next = Look.pill(on, Look.PLAIN, to == 0 ? "Next" : "Invite", this::next);
        next.setTextColor(on.getColor(R.color.accent));
        // At the right of the way back.
        View back = c.getChildAt(0);
        c.removeViewAt(0);
        LinearLayout top = Look.row(on);
        top.addView(back);
        top.addView(new View(on), new LinearLayout.LayoutParams(0, 1, 1));
        top.addView(next, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        c.addView(top, 0);
        search = Look.field(on, "Search your contacts", true);
        search.setSingleLine();
        search.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence x, int a, int b, int d) { }
            @Override public void onTextChanged(CharSequence x, int a, int b, int d) { }
            @Override public void afterTextChanged(Editable x) { filter(); }
        });
        Look.add(c, search, 14);
        strip = new HorizontalScrollView(on);
        strip.setHorizontalScrollBarEnabled(false);
        picked = Look.row(on);
        strip.addView(picked);
        strip.setVisibility(View.GONE);
        Look.add(c, strip, 12);
        list = Look.card(c, 14);
        none = Look.text(on, "", 15, R.color.dim);
        none.setVisibility(View.GONE);
        Look.add(c, none, 12);
        TextView t = say(c, SERVER, 16);
        t.setTextSize(13.5f);
        t.setTextColor(on.getColor(R.color.dim));
        ready();
        return Look.scroll(c);
    }

    @Override void update(JSONObject s) {
        JSONArray all = s.optJSONArray("contacts");
        List<JSONObject> can = new ArrayList<>();
        StringBuilder key = new StringBuilder("|");
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject p = all.optJSONObject(i);
            if (!p.optString("standing").equals("connected") || there.contains(p.optInt("n"))) continue;
            can.add(p);
            key.append(p.optInt("n")).append(People.name(p)).append(checked(p)).append(p.optString("face")).append(p.optInt("drawn"));
        }
        if (key.toString().equals(shown)) return;
        shown = key.toString();
        can.sort((a, b) -> People.name(a).compareToIgnoreCase(People.name(b)));
        list.removeAllViews();
        rows.clear();
        for (JSONObject p : can) row(p);
        none.setText("Add someone to your contacts first. Then you can put them in a group.");
        filter();
    }

    static String checked(JSONObject p) {
        return p.optBoolean("met") ? "Checked in person" : p.optBoolean("compared") ? "Checked by phone" : "Not checked yet";
    }

    private void row(JSONObject p) {
        int n = p.optInt("n");
        Check check = new Check(on);
        check.set(chosen.containsKey(n), false);
        LinearLayout r = person(list, p, People.name(p), checked(p), check, () -> toggle(p));
        r.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(v, i);
                i.setClassName("android.widget.CheckBox");
                i.setCheckable(true);
                i.setChecked(chosen.containsKey(n));
            }
        });
        rows.put(n, new Row(r, check));
    }

    /** A line of a card with somebody's face in front. */
    static LinearLayout person(LinearLayout card, JSONObject face, String name, String more, View end, Runnable tap) {
        MainActivity on = (MainActivity) card.getContext();
        LinearLayout r = Look.line(card, 0, name, more, end, tap);
        Face f = new Face(on);
        f.set(face);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 42), Look.dp(on, 42));
        q.rightMargin = Look.dp(on, 13);
        r.addView(f, 0, q);
        return r;
    }

    private void filter() {
        String words = search.getText().toString().trim().toLowerCase();
        int seen = 0;
        for (var e : rows.entrySet()) {
            JSONObject p = Person.find(on.state(), e.getKey());
            boolean is = p != null && People.name(p).toLowerCase().contains(words);
            e.getValue().view().setVisibility(is ? View.VISIBLE : View.GONE);
            if (is) seen++;
        }
        list.setVisibility(seen == 0 ? View.GONE : View.VISIBLE);
        if (!rows.isEmpty()) none.setText("Nobody by that name");
        none.setVisibility(seen == 0 ? View.VISIBLE : View.GONE);
    }

    private void toggle(JSONObject p) {
        int n = p.optInt("n");
        Look.tick(view);
        if (chosen.remove(n) == null) chosen.put(n, p);
        Row r = rows.get(n);
        if (r != null) r.check().set(chosen.containsKey(n), true);
        picked.removeAllViews();
        for (JSONObject x : chosen.values()) {
            LinearLayout one = Look.column(on);
            one.setGravity(Gravity.CENTER_HORIZONTAL);
            Face f = new Face(on);
            f.set(x);
            one.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 52), Look.dp(on, 52)));
            TextView t = Look.text(on, People.name(x), 12.5f, R.color.mid);
            t.setSingleLine();
            t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            t.setGravity(Gravity.CENTER);
            Look.add(one, t, 4);
            Look.press(one, Look.round(0, Look.dp(on, 14)), Look.dp(on, 14), () -> toggle(x));
            one.setContentDescription("Remove " + People.name(x));
            picked.addView(one, new LinearLayout.LayoutParams(Look.dp(on, 72), LayoutParams.WRAP_CONTENT));
            if (x.optInt("n") == n) Look.pop(one, .5f);
        }
        boolean any = !chosen.isEmpty();
        if (any && strip.getVisibility() != View.VISIBLE) Look.rise(strip, 8);
        strip.setVisibility(any ? View.VISIBLE : View.GONE);
        strip.post(() -> strip.smoothScrollTo(picked.getWidth(), 0));
        ready();
    }

    private void ready() {
        next.setEnabled(!chosen.isEmpty());
        next.setAlpha(chosen.isEmpty() ? .35f : 1);
    }

    private void next() {
        on.hideKeys();
        List<JSONObject> who = new ArrayList<>(chosen.values());
        if (to == 0) {
            on.push(new Name(on, who));
            return;
        }
        next.setEnabled(false);
        on.act(() -> invite(to, who), wrong -> {
            if (!wrong.isEmpty()) on.tell(wrong);
            on.pop();
        });
    }

    /** Invites each of them. Gives back what went wrong for the last one that couldn't be, or nothing. */
    private static String invite(int group, List<JSONObject> who) {
        String wrong = "";
        for (JSONObject p : who)
            try {
                Core.json("group-invite", group, p.optInt("n"));
            } catch (Core.Problem e) {
                wrong = People.name(p) + " wasn't invited. " + e.getMessage();
            }
        return wrong;
    }

    /** A round box that fills when it is chosen. */
    static final class Check extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Spring at = new Spring(0, .004f, v -> invalidate());
        private final android.graphics.drawable.Drawable mark;

        Check(MainActivity on) {
            super(on);
            at.like(.3f, .62f);
            mark = Look.icon(on, R.drawable.i_check, on.getColor(R.color.on_accent));
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void set(boolean is, boolean moving) {
            if (moving && Look.moves()) at.go(is ? 1 : 0);
            else at.set(is ? 1 : 0);
            invalidate();
        }

        @Override protected void onMeasure(int w, int h) { setMeasuredDimension(Look.dp(getContext(), 26), Look.dp(getContext(), 26)); }

        @Override protected void onDraw(Canvas c) {
            float v = Math.max(0, at.now()), x = getWidth() / 2f, y = getHeight() / 2f, r = x - Look.dp(getContext(), 1);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(Look.dp(getContext(), 1.6f));
            p.setColor(getContext().getColor(R.color.dim));
            c.drawCircle(x, y, r, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(getContext().getColor(R.color.accent));
            c.drawCircle(x, y, (r + Look.dp(getContext(), 1)) * v, p);
            int k = Math.round(Look.dp(getContext(), 8) * v);
            mark.setBounds((int) x - k, (int) y - k, (int) x + k, (int) y + k);
            if (k > 0) mark.draw(c);
        }
    }

    /** The faces that stand for people who aren't a group yet. */
    static JSONObject several(String title, List<JSONObject> who) {
        try {
            JSONArray faces = new JSONArray();
            for (JSONObject p : who) faces.put(p.has("n") ? new JSONObject().put("n", p.optInt("n")).put("name", People.name(p)) : p);
            return new JSONObject().put("group", true).put("name", title).put("faces", faces);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static void big(MainActivity on, LinearLayout in, Face f) {
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(Look.dp(on, 112), Look.dp(on, 112));
        q.gravity = Gravity.CENTER_HORIZONTAL;
        in.addView(f, q);
    }

    // -- the name

    /** What the group is called and looks like, and what happens then. */
    static final class Name extends Page {
        private final List<JSONObject> who;
        private byte[] picture;
        private Face face;
        private EditText field;
        private TextView invite;

        Name(MainActivity on, List<JSONObject> who) {
            super(on);
            this.who = who;
        }

        @Override View make() {
            LinearLayout c = plain("Name the group");
            face = new Face(on);
            face.set(several("?", who));
            big(on, c, face);
            ((LinearLayout.LayoutParams) face.getLayoutParams()).topMargin = Look.dp(on, 22);
            TextView choose = Look.pill(on, Look.PLAIN, "Choose a picture", () -> Pictures.choose(on, u -> Pictures.small(on, u, (b, bytes) -> {
                picture = bytes;
                face.show(b);
                Look.pop(face, .8f);
            })));
            choose.setTextColor(on.getColor(R.color.accent));
            Look.add(c, choose, 4);
            field = Look.field(on, "Name", false);
            field.setSingleLine();
            field.setGravity(Gravity.CENTER);
            field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
            field.setFilters(new android.text.InputFilter[] {new android.text.InputFilter.LengthFilter(40)});
            Look.add(c, field, 8);
            Look.heading(c, "What happens now", 22);
            LinearLayout k = Look.card(c, 0);
            Look.line(k, 0, "Each of them is asked first", "They see the name and who is in it.", null, null);
            Look.line(k, 0, "You run it at first", "You can make others admins, and they can add and remove people too.", null, null);
            for (JSONObject p : who) {
                if (p.optBoolean("met") || p.optBoolean("compared")) continue;
                String name = People.name(p);
                Look.line(k, R.drawable.i_shield, "You haven't checked " + name + " yet", "Compare four words with " + name + ", so you know who you let in.",
                    Look.small(on, R.drawable.i_next, R.color.dim), () -> on.push(new Person(on, p.optInt("n"))));
            }
            invite = Look.pill(on, Look.FULL, who.size() == 1 ? "Invite 1 person" : "Invite " + who.size() + " people", this::found);
            Look.add(c, invite, 22);
            Runnable ready = () -> {
                boolean is = !field.getText().toString().isBlank();
                invite.setEnabled(is);
                invite.setAlpha(is ? 1 : .4f);
            };
            field.addTextChangedListener(new TextWatcher() {
                @Override public void beforeTextChanged(CharSequence x, int a, int b, int d) { }
                @Override public void onTextChanged(CharSequence x, int a, int b, int d) { }
                @Override public void afterTextChanged(Editable x) { ready.run(); }
            });
            ready.run();
            return Look.scroll(c);
        }

        private void found() {
            String title = field.getText().toString().trim(), me = on.state().optString("name");
            byte[] bytes = picture;
            invite.setEnabled(false);
            on.hideKeys();
            String[] wrong = {""};
            on.act(() -> {
                int n = Core.json("group-new", title, me).optInt("n");
                if (bytes != null) Core.run("group-act", n, "picture", bytes);
                wrong[0] = invite(n, who);
                return n;
            }, n -> {
                on.only(new People(on));
                on.push(new Talk(on, n));
                if (!wrong[0].isEmpty()) on.tell(wrong[0]);
            }, why -> {
                invite.setEnabled(true);
                on.tell(why);
            });
        }
    }

    // -- with a link

    /** The letters that somebody gave us, and the name we go by there. */
    static final class Join extends Page {
        Join(MainActivity on) { super(on); }

        @Override View make() {
            LinearLayout c = plain("Join with a link");
            say(c, "Paste the letters that somebody gave you. An admin of the group has to let you in.", 10);
            EditText letters = Look.add(c, Look.field(on, "Letters of the link", true), 18);
            letters.setMaxLines(5);
            letters.setSingleLine(false);
            letters.setHorizontallyScrolling(false);
            // The letters are shown one by one. Otherwise an x between two digits looks like a times sign.
            letters.setFontFeatureSettings("calt 0");
            Look.heading(c, "The name you go by", 22);
            EditText name = Look.add(c, Look.field(on, "Your name", false), 0);
            name.setSingleLine();
            name.setText(on.state().optString("name"));
            var wrong = Look.wrong(c, letters, name);
            Look.add(c, Look.pill(on, Look.FULL, "Ask to join", () -> {
                String l = letters.getText().toString(), me = name.getText().toString().trim();
                on.hideKeys();
                on.act(() -> Core.run("group-ask", l, me), r -> on.only(new People(on)), wrong);
            }), 22);
            return Look.scroll(c);
        }
    }

    // -- the invitation

    /** Somebody asks us into their group. */
    static final class Invitation extends Page {
        private final int from;
        private final String id;
        private LinearLayout c;
        private boolean done;

        Invitation(MainActivity on, int from, String id) {
            super(on);
            this.from = from;
            this.id = id;
        }

        @Override View make() {
            c = plain("");
            c.removeViewAt(c.getChildCount() - 1);
            JSONObject it = find(on.state());
            if (it == null) return Look.scroll(c);
            JSONObject p = Person.find(on.state(), from);
            String title = it.optString("title"), who = it.optString("from");
            JSONArray names = it.optJSONArray("people");
            List<JSONObject> all = new ArrayList<>();
            for (int i = 0; names != null && i < names.length(); i++) {
                try {
                    all.add(new JSONObject().put("name", names.optString(i)));
                } catch (JSONException e) {
                    throw new IllegalStateException(e);
                }
            }
            Face f = new Face(on);
            f.set(several(title, all));
            big(on, c, f);
            TextView t = Look.title(on, title);
            t.setGravity(Gravity.CENTER);
            Look.add(c, t, 14);
            say(c, who + " invites you to this group.", 6).setGravity(Gravity.CENTER);
            Look.heading(c, "Who is in it", 24);
            LinearLayout k = Look.card(c, 0);
            for (JSONObject x : all) {
                String name = x.optString("name");
                boolean theirs = name.equals(who) && p != null, checked = theirs && (p.optBoolean("met") || p.optBoolean("compared"));
                person(k, theirs ? p : x, name, theirs ? "Invites you. Your contact" : null, checked ? Look.text(on, "Checked", 13.5f, R.color.accent) : null, null);
            }
            String me = on.state().optString("name");
            TextView note = say(c, "They will see the name you go by" + (me.isEmpty() ? "" : ", " + me + ",") + " and what you write there. You won't see what was written before you joined.", 18);
            note.setTextSize(14.5f);
            TextView join = Look.pill(on, Look.FULL, "Join", () -> {
                if (done) return;
                done = true;
                on.act(() -> Core.json("group-yes", from, id, me).optInt("n"), n -> {
                    on.only(new People(on));
                    on.push(new Talk(on, n));
                }, why -> {
                    done = false;
                    on.tell(why);
                });
            });
            Look.add(c, join, 22);
            Look.add(c, Look.pill(on, Look.PLAIN, "No, thanks", () -> {
                if (done) return;
                done = true;
                on.act(() -> Core.run("group-no", from, id), r -> on.back());
            }), 6);
            return Look.scroll(c);
        }

        private JSONObject find(JSONObject s) {
            JSONArray all = s.optJSONArray("invitations");
            for (int i = 0; all != null && i < all.length(); i++)
                if (all.optJSONObject(i).optString("id").equals(id)) return all.optJSONObject(i);
            return null;
        }
    }
}
