package org.avilalabs.allodialmessages;

import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.HashSet;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A group: who is in it, and what there is to do. */
final class Group extends Page {
    private static final String[] NOTIFY = {"All messages", "Only when somebody mentions you", "Nothing"};

    private final int n;
    private LinearLayout c;
    private String shown = "";

    Group(MainActivity on, int n) {
        super(on);
        this.n = n;
    }

    @Override String tag() { return "group:" + n; }

    @Override View make() {
        c = Look.column(on);
        return Look.scroll(c);
    }

    @Override void update(JSONObject s) {
        fetch(on, n, g -> {
            JSONObject p = Person.find(on.state(), n);
            if (p == null) return;
            String key = g.toString() + p.optInt("pin") + p.optString("face") + p.optInt("notify");
            if (key.equals(shown)) return;
            shown = key;
            c.removeAllViews();
            c.addView(all(g, p));
        });
    }

    /** What the page of a group has to show. Nothing comes back for one that isn't there any more. */
    static void fetch(MainActivity on, int n, Consumer<JSONObject> then) {
        on.act(() -> Core.json("group-page", n), then, why -> { });
    }

    private LinearLayout all(JSONObject g, JSONObject p) {
        LinearLayout in = plain("");
        in.removeViewAt(in.getChildCount() - 1);
        boolean here = g.optBoolean("in");
        JSONObject buttons = g.optJSONObject("buttons");
        boolean named = here && buttons.optBoolean("name");
        Face f = new Face(on);
        f.set(p);
        if (named) {
            f.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            f.setContentDescription("Change the picture");
            f.setAccessibilityDelegate(Look.BUTTON);
            f.setOnClickListener(v -> picture(g.has("face")));
        }
        GroupNew.big(on, in, f);
        TextView title = Look.title(on, g.optString("title"));
        title.setGravity(Gravity.CENTER);
        Look.add(in, title, 14);
        if (!here) {
            say(in, "You aren't in this group.", 8).setGravity(Gravity.CENTER);
            LinearLayout k = Look.card(in, 22);
            red(k, "Delete the group and its messages", () -> Person.remove(on, p));
            return in;
        }
        int people = g.optInt("people");
        String about = g.optString("about");
        say(in, (people == 1 ? "1 person" : people + " people") + (about.isEmpty() ? "" : ". " + about), 6).setGravity(Gravity.CENTER);
        tools(in, p);
        members(in, g);
        LinearLayout k = Look.card(in, 12);
        if (named) Look.line(k, R.drawable.i_edit, "Name and description", null, next(), () -> rename(g));
        Look.line(k, R.drawable.i_shield, "What people may do", null, next(), () -> on.push(new May(on, n)));
        int timer = g.optInt("timer");
        Look.line(k, R.drawable.i_clock, "Disappearing messages", timer == 0 ? "Off" : "After " + Talk.timeName(timer), buttons.optBoolean("timer") ? next() : null,
            buttons.optBoolean("timer") ? () -> times(timer) : null);
        Look.line(k, R.drawable.i_picture, "Photos and files", null, next(), () -> on.push(new Storage(on, n)));
        red(Look.card(in, 12), "Leave the group", () -> leave(g));
        return in;
    }

    private View next() { return Look.small(on, R.drawable.i_next, R.color.dim); }

    private void red(LinearLayout k, String words, Runnable tap) {
        LinearLayout r = Look.line(k, R.drawable.i_trash, words, null, null, tap);
        ((TextView) ((LinearLayout) r.getChildAt(1)).getChildAt(0)).setTextColor(on.getColor(R.color.red));
        ((android.widget.ImageView) r.getChildAt(0)).setImageDrawable(Look.icon(on, R.drawable.i_trash, on.getColor(R.color.red)));
    }

    private void tools(LinearLayout in, JSONObject p) {
        boolean pin = p.optInt("pin") > 0;
        int notify = p.optInt("notify");
        LinearLayout r = Look.row(on);
        tool(r, R.drawable.i_chat, "Write", false, () -> {
            on.pop();
            if (!(on.front() instanceof Talk)) on.push(new Talk(on, n));
        });
        tool(r, R.drawable.i_search, "Search", false, () -> on.push(new Find(on, n)));
        tool(r, R.drawable.i_pin, pin ? "Pinned" : "Pin", pin, () -> on.command("pin", n, pin ? 0 : 1));
        tool(r, notify == 2 ? R.drawable.i_mute : R.drawable.i_bell, notify == 0 ? "All" : notify == 1 ? "@ only" : "Off", false, () -> {
            Sheet s = new Sheet(on, "Notify me about");
            for (int i = 0; i < NOTIFY.length; i++) {
                int level = i;
                s.choice(NOTIFY[i], i == notify, () -> on.command("group-notify", n, level));
            }
        });
        Look.add(in, r, 20);
    }

    private void tool(LinearLayout to, int icon, String words, boolean is, Runnable tap) {
        LinearLayout b = Look.column(on);
        b.setGravity(Gravity.CENTER);
        b.setPadding(0, Look.dp(on, 11), 0, Look.dp(on, 9));
        b.addView(Look.small(on, icon, is ? R.color.on_accent : R.color.ink), new LinearLayout.LayoutParams(Look.dp(on, 24), Look.dp(on, 24)));
        TextView t = Look.weight(Look.text(on, words, 13, is ? R.color.on_accent : R.color.ink), 480);
        t.setSingleLine();
        t.setGravity(Gravity.CENTER);
        Look.add(b, t, 4);
        Look.press(b, Look.round(on.getColor(is ? R.color.accent : R.color.on), Look.dp(on, 18)), Look.dp(on, 18), tap);
        Look.gives(b);
        b.setContentDescription(words);
        b.setSelected(is);
        b.setAccessibilityDelegate(Look.BUTTON);
        LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
        if (to.getChildCount() > 0) q.leftMargin = Look.dp(on, 8);
        to.addView(b, q);
    }

    /** Their picture, as far as we know them. */
    static JSONObject face(MainActivity on, JSONObject member) {
        JSONObject known = member.has("contact") ? Person.find(on.state(), member.optInt("contact")) : null;
        if (known != null) return known;
        try {
            return new JSONObject().put("name", member.optString("name"));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void members(LinearLayout in, JSONObject g) {
        LinearLayout k = Look.card(in, 22);
        JSONArray all = g.optJSONArray("members");
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject m = all.optJSONObject(i);
            boolean me = m.optBoolean("me"), known = m.has("contact"), checked = !m.optString("checked").isEmpty();
            String more = m.optBoolean("admin") ? m.optBoolean("founder") ? "Admin. Started the group" : "Admin"
                : me ? null : known ? "Your contact" : m.has("added_by") ? "Added by " + m.optString("added_by") + ". Not in your contacts" : "Not in your contacts";
            TextView end = me || !known ? null : Look.text(on, checked ? "Checked" : "Compare", 13.5f, checked ? R.color.dim : R.color.accent);
            GroupNew.person(k, face(on, m), me ? m.optString("name") + " (you)" : m.optString("name"), more, end,
                me ? null : () -> on.push(new Member(on, n, m.optString("id"))));
        }
        if (g.optJSONObject("buttons").optBoolean("add"))
            Look.line(k, R.drawable.i_plus, "Add people", null, null, () -> {
                HashSet<Integer> there = new HashSet<>();
                for (int i = 0; all != null && i < all.length(); i++) there.add(all.optJSONObject(i).optInt("contact"));
                on.push(new GroupNew(on, n, there));
            });
    }

    private void picture(boolean has) {
        Sheet s = new Sheet(on, "Picture of the group");
        Look.add(s.in, Look.text(on, "Everybody in the group sees it.", 14, R.color.dim), 6);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Choose a picture", () -> {
            s.close();
            Pictures.choose(on, u -> Pictures.small(on, u, (b, bytes) -> on.command("group-act", n, "picture", bytes)));
        }), 14);
        if (has) Look.add(s.in, Look.pill(on, Look.PLAIN, "Remove the picture", () -> {
            s.close();
            on.command("group-act", n, "picture", new byte[0]);
        }), 4);
    }

    private void rename(JSONObject g) {
        Sheet s = new Sheet(on, "Name and description");
        EditText name = Look.add(s.in, Look.field(on, "Name", false), 14);
        name.setSingleLine();
        name.setText(g.optString("title"));
        EditText about = Look.add(s.in, Look.field(on, "What it is for", false), 10);
        about.setText(g.optString("about"));
        Look.add(s.in, Look.pill(on, Look.FULL, "Save", () -> {
            String a = name.getText().toString().trim(), b = about.getText().toString().trim();
            if (a.isEmpty()) return;
            s.close();
            if (!a.equals(g.optString("title"))) on.command("group-act", n, "name", a);
            if (!b.equals(g.optString("about"))) on.command("group-act", n, "about", b);
        }), 16);
    }

    private void times(int now) {
        Sheet s = new Sheet(on, "Disappearing messages");
        Look.add(s.in, Look.text(on, "New messages are deleted from everybody's phone this long after they arrive. Nothing stops anybody from taking a picture of the screen.",
            14.5f, R.color.mid), 8);
        for (int i = 0; i < Talk.TIMES.length; i++) {
            int seconds = Talk.TIMES[i];
            s.choice(Talk.TIME_NAMES[i], seconds == now, () -> on.command("group-act", n, "timer", seconds));
        }
    }

    // -- leaving

    private void leave(JSONObject g) {
        Sheet s = new Sheet(on, "Leave " + g.optString("title") + "?");
        Look.add(s.in, Look.text(on, "Everybody will see that you left, and this conversation is deleted from your phone. To come back, somebody has to invite you again.",
            16, R.color.mid), 10);
        // Whoever runs it alone says who does so after them.
        String[] next = {""};
        boolean asks = g.optBoolean("asks_who_follows");
        TextView[] leave = new TextView[1];
        if (asks) {
            Look.heading(s.in, "Who runs it after you?", 18);
            LinearLayout k = Look.card(s.in, 0);
            JSONArray all = g.optJSONArray("members");
            java.util.List<GroupNew.Check> checks = new java.util.ArrayList<>();
            for (int i = 0; all != null && i < all.length(); i++) {
                JSONObject m = all.optJSONObject(i);
                if (m.optBoolean("me")) continue;
                GroupNew.Check check = new GroupNew.Check(on);
                checks.add(check);
                GroupNew.person(k, face(on, m), m.optString("name"), null, check, () -> {
                    next[0] = m.optString("id");
                    for (GroupNew.Check x : checks) x.set(x == check, true);
                    Look.tick(check);
                    leave[0].setEnabled(true);
                    leave[0].setAlpha(1);
                });
            }
        }
        leave[0] = Look.pill(on, Look.FULL, "Leave", () -> {
            s.close();
            on.act(() -> Core.run("group-leave", n, next[0]), r -> on.only(new People(on)));
        });
        // With nobody else in it, there is nobody to choose.
        if (asks && g.optInt("people") > 1) {
            leave[0].setEnabled(false);
            leave[0].setAlpha(.4f);
        }
        Look.add(s.in, leave[0], 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    // -- what people may do

    /** What everybody may do, and who the admins are. */
    static final class May extends Page {
        private static final String[][] RIGHTS = {{"write", "Write"}, {"add", "Add people"}, {"name", "Name and picture"}, {"pin", "Pin"}};

        private final int n;
        private LinearLayout in;
        private String shown = "";

        May(MainActivity on, int n) {
            super(on);
            this.n = n;
        }

        @Override View make() {
            LinearLayout c = plain("What people may do");
            in = Look.column(on);
            Look.add(c, in, 0);
            return Look.scroll(c);
        }

        @Override void update(JSONObject s) {
            fetch(on, n, g -> {
                if (!g.optBoolean("in")) return;
                String key = g.optJSONObject("everybody") + "" + g.optJSONObject("buttons").optBoolean("may") + g.optJSONArray("members");
                if (key.equals(shown)) return;
                shown = key;
                in.removeAllViews();
                if (g.optJSONObject("buttons").optBoolean("may")) {
                    Look.heading(in, "Everybody", 22);
                    LinearLayout k = Look.card(in, 0);
                    JSONObject may = g.optJSONObject("everybody");
                    for (String[] right : RIGHTS)
                        Toggle.line(k, 0, right[1], null, may.optBoolean(right[0]), is -> on.act(() -> Core.run("group-act", n, "may", right[0] + (is ? " 1" : " 0")),
                            r -> { }, why -> {
                                on.tell(why);
                                shown = "";
                                update(on.state());
                            }));
                }
                Look.heading(in, "Admins", 22);
                LinearLayout k = Look.card(in, 0);
                JSONArray all = g.optJSONArray("members");
                for (int i = 0; all != null && i < all.length(); i++) {
                    JSONObject m = all.optJSONObject(i);
                    if (m.optBoolean("admin")) GroupNew.person(k, face(on, m), m.optBoolean("me") ? m.optString("name") + " (you)" : m.optString("name"), null, null, null);
                }
                TextView t = say(in, "An admin can remove everybody except those who were admins before them. If the last admin leaves, nobody can be added any more.", 14);
                t.setTextSize(13.5f);
                t.setTextColor(on.getColor(R.color.dim));
            });
        }
    }
}
