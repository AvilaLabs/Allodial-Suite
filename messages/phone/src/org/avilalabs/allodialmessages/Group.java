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
    private static final String[] NOTIFY = {"All messages", "Only when you’re mentioned", "Nothing"};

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
            boolean asked = p.optBoolean("asked"), waits = p.optString("standing").equals("waiting");
            say(in, asked ? "Request sent. An admin has to let you in." : "You’re not in this group.", 8).setGravity(Gravity.CENTER);
            LinearLayout k = Look.card(in, 22);
            // What we are still on the way into has to be left, and nothing else is there to delete.
            if (waits) red(k, "Cancel request", () -> on.act(() -> Core.run("group-leave", n, ""), r -> on.only(new People(on))));
            else red(k, "Delete group and messages", () -> Person.remove(on, p));
            return in;
        }
        String about = g.optString("about");
        say(in, count(g) + (about.isEmpty() ? "" : ". " + about), 6).setGravity(Gravity.CENTER);
        tools(in, p);
        members(in, g);
        pinned(in, g);
        LinearLayout k = Look.card(in, 12);
        if (named) Look.line(k, R.drawable.i_edit, "Name and description", null, next(), () -> rename(g));
        Look.line(k, R.drawable.i_shield, "Member permissions", null, next(), () -> on.push(new May(on, n)));
        int timer = g.optInt("timer");
        Look.line(k, R.drawable.i_clock, "Disappearing messages", timer == 0 ? "Off" : "After " + Talk.timeName(timer), buttons.optBoolean("timer") ? next() : null,
            buttons.optBoolean("timer") ? () -> times(timer) : null);
        if (buttons.optBoolean("open_link") || buttons.optBoolean("close_link") || g.has("link")) {
            int asking = buttons.optBoolean("add") ? g.optJSONArray("asking").length() : 0;
            Look.line(k, R.drawable.i_link, "Invitation link", asking == 0 ? g.has("link") ? "On" : "Off" : asking == 1 ? "1 person asks to join" : asking + " people ask to join",
                asking == 0 ? next() : mark(asking), () -> on.push(new Door(on, n)));
        }
        Look.line(k, R.drawable.i_picture, "Photos and files", null, next(), () -> on.push(new Storage(on, n)));
        if (g.has("kept_at")) {
            TextView t = say(in, g.optString("title") + " isn’t backed up yet. If you lose this phone before " + Talk.clock(on, g.optLong("kept_at"))
                + ", you’ll need a new invitation.", 14);
            t.setTextSize(13.5f);
            t.setPadding(Look.dp(on, 4), 0, Look.dp(on, 4), 0);
        }
        red(Look.card(in, 12), "Leave the group", () -> leave(g));
        return in;
    }

    private View next() { return Look.small(on, R.drawable.i_next, R.color.dim); }

    private View mark(int k) {
        TextView t = Look.weight(Look.text(on, "+" + k, 12, R.color.on_accent), 600);
        t.setGravity(Gravity.CENTER);
        t.setMinWidth(Look.dp(on, 24));
        t.setMinHeight(Look.dp(on, 24));
        t.setPadding(Look.dp(on, 7), 0, Look.dp(on, 7), 0);
        t.setBackground(Look.round(on.getColor(R.color.accent), Look.dp(on, 12)));
        return t;
    }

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

    /** How many are in it, and how many we invited who aren't. */
    static String count(JSONObject g) {
        int people = g.optInt("people");
        JSONArray waiting = g.optJSONArray("waiting");
        String in = people == 1 ? "Only you" : people + " people";
        return waiting == null ? in : in + (people == 1 ? ". " : ", ") + waiting.length() + " invited";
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

    private void pinned(LinearLayout in, JSONObject g) {
        JSONArray all = g.optJSONArray("pinned");
        if (all == null || all.length() == 0) return;
        Look.heading(in, "Pinned messages", 22);
        LinearLayout k = Look.card(in, 0);
        for (int i = 0; i < all.length(); i++) {
            JSONObject x = all.optJSONObject(i);
            String id = x.optString("id");
            LinearLayout r = Look.line(k, R.drawable.i_pin, x.optString("text").replace('\n', ' '), x.optString("writer"), null, () -> {
                on.pop();
                if (on.front() instanceof Talk t) t.jump(id);
                else on.push(new Talk(on, n, id));
            });
            TextView t = (TextView) ((LinearLayout) r.getChildAt(1)).getChildAt(0);
            t.setMaxLines(2);
            t.setEllipsize(android.text.TextUtils.TruncateAt.END);
        }
    }

    private void members(LinearLayout in, JSONObject g) {
        LinearLayout k = Look.card(in, 22);
        JSONArray all = g.optJSONArray("members");
        for (int i = 0; all != null && i < all.length(); i++) {
            JSONObject m = all.optJSONObject(i);
            boolean me = m.optBoolean("me"), known = m.has("contact"), checked = !m.optString("checked").isEmpty();
            String more = m.optBoolean("admin") ? m.optBoolean("founder") ? "Admin, created the group" : "Admin"
                : me ? null : known ? "Your contact" : m.has("added_by") ? "Added by " + m.optString("added_by") + ". Not in your contacts" : "Not in your contacts";
            TextView end = me || !known ? null : Look.text(on, checked ? "Checked" : "Compare", 13.5f, checked ? R.color.dim : R.color.accent);
            GroupNew.person(k, face(on, m), me ? m.optString("name") + " (you)" : m.optString("name"), more, end,
                me ? null : () -> on.push(new Member(on, n, m.optString("id"))));
        }
        JSONArray waiting = g.optJSONArray("waiting");
        HashSet<Integer> asked = new HashSet<>();
        for (int i = 0; waiting != null && i < waiting.length(); i++) {
            int who = waiting.optJSONObject(i).optInt("n");
            JSONObject p = Person.find(on.state(), who);
            if (p == null) continue;
            asked.add(who);
            GroupNew.person(k, p, People.name(p), "Invited", null, () -> invited(who, People.name(p)));
        }
        if (g.optJSONObject("buttons").optBoolean("add"))
            Look.line(k, R.drawable.i_plus, "Add people", null, null, () -> {
                HashSet<Integer> there = new HashSet<>(asked);
                for (int i = 0; all != null && i < all.length(); i++) there.add(all.optJSONObject(i).optInt("contact"));
                on.push(new GroupNew(on, n, there));
            });
    }

    /** Somebody who was invited and hasn't joined. */
    private void invited(int who, String name) {
        Sheet s = new Sheet(on, name);
        Look.add(s.in, Look.text(on, "They haven’t joined yet.", 14.5f, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Invite again", () -> {
            s.close();
            on.act(() -> Core.run("group-invite", n, who), r -> on.tell("Invitation sent."), on::tell);
        }), 14);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel invitation", () -> {
            s.close();
            on.command("group-uninvite", n, who);
        }), 4);
    }

    private void picture(boolean has) {
        Sheet s = new Sheet(on, "Group picture");
        Look.add(s.in, Look.text(on, "Everyone in the group can see it.", 14, R.color.dim), 6);
        Look.add(s.in, Look.pill(on, Look.SOFT, "Choose an image", () -> {
            s.close();
            Pictures.choose(on, u -> Pictures.small(on, u, (b, bytes) -> on.command("group-act", n, "picture", bytes)));
        }), 14);
        if (has) Look.add(s.in, Look.pill(on, Look.PLAIN, "Remove photo", () -> {
            s.close();
            on.command("group-act", n, "picture", new byte[0]);
        }), 4);
    }

    private void rename(JSONObject g) {
        Sheet s = new Sheet(on, "Name and description");
        EditText name = Look.add(s.in, Look.field(on, "Name", false), 14);
        name.setSingleLine();
        name.setText(g.optString("title"));
        EditText about = Look.add(s.in, Look.field(on, "Description", false), 10);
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
        Look.add(s.in, Look.text(on, "New messages are deleted from everyone’s phone after this time. People can still take screenshots.",
            14.5f, R.color.mid), 8);
        for (int i = 0; i < Talk.TIMES.length; i++) {
            int seconds = Talk.TIMES[i];
            s.choice(Talk.TIME_NAMES[i], seconds == now, () -> on.command("group-act", n, "timer", seconds));
        }
    }

    // -- leaving

    private void leave(JSONObject g) {
        Sheet s = new Sheet(on, "Leave " + g.optString("title") + "?");
        Look.add(s.in, Look.text(on, "Everyone will see that you left, and this chat will be deleted from your phone. To come back, you’ll "
            + "need a new invitation.",
            16, R.color.mid), 10);
        // Whoever runs it alone says who does so after them.
        String[] next = {""};
        boolean asks = g.optBoolean("asks_who_follows");
        TextView[] leave = new TextView[1];
        if (asks) {
            Look.heading(s.in, "Choose a new admin", 18);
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

    // -- the link

    /** The link that lets somebody ask to join, and who has asked. */
    static final class Door extends Page {
        private final int n;
        private LinearLayout in;
        private String shown = "";

        Door(MainActivity on, int n) {
            super(on);
            this.n = n;
        }

        @Override View make() {
            LinearLayout c = plain("Invitation link");
            say(c, "Anyone with the link can ask to join. An admin has to approve them.", 10);
            in = Look.column(on);
            Look.add(c, in, 0);
            return Look.scroll(c);
        }

        @Override void update(JSONObject s) {
            fetch(on, n, g -> {
                if (!g.optBoolean("in")) return;
                JSONObject buttons = g.optJSONObject("buttons");
                String key = g.optString("link") + g.optJSONArray("asking") + buttons.optBoolean("open_link") + buttons.optBoolean("close_link") + buttons.optBoolean("add");
                if (key.equals(shown)) return;
                shown = key;
                in.removeAllViews();
                asking(g, buttons);
                String link = g.optString("link");
                if (link.isEmpty()) {
                    if (buttons.optBoolean("open_link")) Look.add(in, Look.pill(on, Look.FULL, "Create link", () -> on.command("group-link", n)), 22);
                    else say(in, "No link", 22);
                    return;
                }
                Look.heading(in, "The link", 22);
                LinearLayout k = Look.card(in, 0);
                int side = Look.dp(on, 18);
                k.setPadding(side, side, side, side);
                TextView letters = Look.text(on, link, 14, R.color.ink);
                letters.setTypeface(android.graphics.Typeface.MONOSPACE);
                letters.setTextIsSelectable(true);
                k.addView(letters);
                Look.add(k, Look.pill(on, Look.FULL, "Copy", () -> {
                    People.copy(on, link);
                    on.tell("Copied");
                }), 16);
                Look.add(k, Look.pill(on, Look.PLAIN, "Share", () -> on.startActivity(android.content.Intent.createChooser(
                    new android.content.Intent(android.content.Intent.ACTION_SEND).setType("text/plain").putExtra(android.content.Intent.EXTRA_TEXT, link), null))), 6);
                TextView t = say(in, "Expires in 14 days", 12);
                t.setTextSize(13.5f);
                t.setTextColor(on.getColor(R.color.dim));
                if (buttons.optBoolean("close_link")) {
                    TextView off = Look.pill(on, Look.PLAIN, "Turn off link", () -> on.command("group-act", n, "close-link", ""));
                    off.setTextColor(on.getColor(R.color.red));
                    Look.add(in, off, 12);
                }
            });
        }

        /** Those who wait come first, since somebody has to answer them. */
        private void asking(JSONObject g, JSONObject buttons) {
            JSONArray all = g.optJSONArray("asking");
            if (all == null || all.length() == 0 || !buttons.optBoolean("add")) return;
            Look.heading(in, "Asking to join", 22);
            for (int i = 0; i < all.length(); i++) {
                JSONObject x = all.optJSONObject(i);
                String name = x.optString("name"), key = x.optString("key");
                LinearLayout k = Look.card(in, i == 0 ? 0 : 10);
                int side = Look.dp(on, 16);
                k.setPadding(side, side, side, side);
                LinearLayout who = Look.row(on);
                Face f = new Face(on);
                try {
                    f.set(new JSONObject().put("name", name));
                } catch (JSONException e) {
                    throw new IllegalStateException(e);
                }
                who.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 42), Look.dp(on, 42)));
                TextView t = Look.weight(Look.text(on, name, 17, R.color.ink), 500);
                t.setPadding(Look.dp(on, 13), 0, 0, 0);
                Look.add(who, t, 0, 0, 1);
                k.addView(who);
                say(k, "Anyone can use this name. Check with " + name + " another way that this is really " + name + ".", 10).setTextSize(14.5f);
                LinearLayout both = Look.row(on);
                both.addView(Look.pill(on, Look.SOFT, "No", () -> on.command("group-let-in", n, key, "no")), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
                LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.4f);
                q.leftMargin = Look.dp(on, 10);
                both.addView(Look.pill(on, Look.FULL, "Let " + name + " in", () -> on.command("group-let-in", n, key, "yes")), q);
                Look.add(k, both, 14);
            }
        }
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
            LinearLayout c = plain("Member permissions");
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
                    Look.heading(in, "Everyone", 22);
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
                TextView t = say(in, "Admins can remove anyone except admins who came before them. If the last admin leaves, no one can be "
                    + "added.", 14);
                t.setTextSize(13.5f);
                t.setTextColor(on.getColor(R.color.dim));
            });
        }
    }
}
