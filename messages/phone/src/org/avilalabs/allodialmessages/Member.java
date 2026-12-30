package org.avilalabs.allodialmessages;

import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/** One of a group, and how far we know who it is. */
final class Member extends Page {
    private final int n;
    private final String id;
    private LinearLayout c;
    private String shown = "";

    Member(MainActivity on, int n, String id) {
        super(on);
        this.n = n;
        this.id = id;
    }

    @Override View make() {
        c = Look.column(on);
        return Look.scroll(c);
    }

    @Override void update(JSONObject s) {
        Group.fetch(on, n, g -> {
            JSONArray all = g.optJSONArray("members");
            JSONObject m = null;
            for (int i = 0; all != null && i < all.length(); i++)
                if (all.optJSONObject(i).optString("id").equals(id)) m = all.optJSONObject(i);
            String key = g.optString("title") + m;
            if (key.equals(shown)) return;
            shown = key;
            c.removeAllViews();
            c.addView(all(g, m));
        });
    }

    private LinearLayout all(JSONObject g, JSONObject m) {
        LinearLayout in = plain("");
        in.removeViewAt(in.getChildCount() - 1);
        if (m == null) {
            say(in, "Not in this group any more.", 30).setGravity(Gravity.CENTER);
            return in;
        }
        String who = m.optString("name"), title = g.optString("title");
        boolean known = m.has("contact"), checked = !m.optString("checked").isEmpty();
        Face f = new Face(on);
        f.set(Group.face(on, m));
        GroupNew.big(on, in, f);
        TextView name = Look.title(on, who);
        name.setGravity(Gravity.CENTER);
        Look.add(in, name, 14);
        String by = m.optString("added_by");
        String came = m.optBoolean("founder") ? who + " started the group." : by.isEmpty() ? "" : (by.equals("you") ? "You" : by) + " added " + who + ".";
        say(in, (known ? "In " + title + ". " : "Goes by this name in " + title + ". ") + came, 6).setGravity(Gravity.CENTER);
        if (!known) {
            LinearLayout k = note(in, "You haven't checked who this is", "Everybody in a group can choose any name. To be sure, add " + who
                + " to your contacts and compare four words on a call. The app then shows here that you did.");
            Look.add(k, Look.pill(on, Look.FULL, "Add " + who + " to my contacts", () -> on.act(() -> Core.run("group-meet", n, id),
                r -> on.tell("Asked " + who + ". You're connected when " + who + "'s phone answers."))), 16);
        } else {
            int contact = m.optInt("contact");
            LinearLayout k = Look.card(in, 22);
            Look.line(k, R.drawable.i_shield, checked ? m.optString("checked").equals("person") ? "Checked in person" : "Checked by phone" : "Not checked yet",
                checked ? null : "Compare four words with " + who + ".", Look.small(on, R.drawable.i_next, R.color.dim), () -> on.push(new Person(on, contact)));
            Look.line(k, R.drawable.i_chat, "Write to " + who, null, Look.small(on, R.drawable.i_next, R.color.dim), () -> on.push(new Talk(on, contact)));
        }
        LinearLayout h = Look.card(in, 12);
        Toggle.line(h, 0, "Hide what " + who + " writes", "Only for you. " + who + " isn't told.", m.optBoolean("hidden"),
            is -> on.command("group-hide", n, id, is ? 1 : 0));
        boolean make = m.optBoolean("make_admin"), back = m.optBoolean("admin_back"), remove = m.optBoolean("remove");
        if (!make && !back && !remove) return in;
        LinearLayout k = Look.card(in, 12);
        if (make) Look.line(k, R.drawable.i_shield, "Make admin", null, null, () -> on.command("group-act", n, "admin", id));
        if (back) Look.line(k, R.drawable.i_undo, "Take back admin", null, null, () -> on.command("group-act", n, "admin-back", id));
        if (remove) {
            LinearLayout r = Look.line(k, R.drawable.i_trash, "Remove from the group", null, null, () -> remove(who));
            ((TextView) ((LinearLayout) r.getChildAt(1)).getChildAt(0)).setTextColor(on.getColor(R.color.red));
            ((android.widget.ImageView) r.getChildAt(0)).setImageDrawable(Look.icon(on, R.drawable.i_trash, on.getColor(R.color.red)));
        }
        TextView t = say(in, "You can do this because you are an admin.", 12);
        t.setTextSize(13.5f);
        t.setTextColor(on.getColor(R.color.dim));
        t.setPadding(Look.dp(on, 4), 0, Look.dp(on, 4), 0);
        return in;
    }

    private LinearLayout note(LinearLayout in, String title, String words) {
        LinearLayout k = Look.card(in, 22);
        int side = Look.dp(on, 18);
        k.setPadding(side, side, side, side);
        LinearLayout r = Look.row(on);
        r.addView(Look.small(on, R.drawable.i_shield, R.color.accent), new LinearLayout.LayoutParams(Look.dp(on, 26), Look.dp(on, 26)));
        TextView t = Look.weight(Look.text(on, title, 18, R.color.ink), 560);
        t.setPadding(Look.dp(on, 11), 0, 0, 0);
        t.setAccessibilityHeading(true);
        Look.add(r, t, 0, 0, 1);
        k.addView(r);
        say(k, words, 9).setTextSize(15.5f);
        return k;
    }

    private void remove(String who) {
        Sheet s = new Sheet(on, "Remove " + who + "?");
        Look.add(s.in, Look.text(on, who + " can't read what is written from now on, as soon as each phone has heard of it. " + who + " keeps what is already there.", 16,
            R.color.mid), 10);
        Look.add(s.in, Look.pill(on, Look.FULL, "Remove", () -> {
            s.close();
            on.act(() -> Core.run("group-act", n, "remove", id), r -> on.back());
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }
}
