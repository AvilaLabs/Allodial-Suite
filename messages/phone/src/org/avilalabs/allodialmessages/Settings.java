package org.avilalabs.allodialmessages;

import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.avilalabs.allodialhandover.Kin;
import org.json.JSONObject;

/** What can be set for the whole app. */
final class Settings extends Page {
    private LinearLayout c;
    private String shown = "";

    Settings(MainActivity on) { super(on); }

    @Override String tag() { return "settings"; }

    @Override View make() {
        c = Look.column(on);
        return Look.scroll(c);
    }

    @Override void update(JSONObject s) {
        String now = s.optInt("sealed") + " " + s.optInt("shown") + " " + s.optInt("seal_days") + " " + s.optString("host") + s.optString("name")
            + s.optBoolean("online") + on.kept("lock", false) + on.kept("shots", true) + Stay.name(on) + Stay.says(on)
            + on.board.ours() + ForApp.now(on, Kin.DRIVE) + ForApp.now(on, Kin.PAY);
        if (now.equals(shown)) return;
        shown = now;
        c.removeAllViews();
        LinearLayout in = plain("Settings");
        c.addView(in);

        Look.heading(in, "Privacy", 22);
        LinearLayout a = Look.card(in, 0);
        Toggle[] lock = {null};
        lock[0] = Toggle.line(a, R.drawable.i_lock, "App lock", "Require your fingerprint or screen lock after 1 minute away",
            on.kept("lock", false), is -> {
                if (is && !Guard.can(on)) {
                    lock[0].set(false);
                    on.tell("Set a screen lock in Android’s settings first.");
                    return;
                }
                Guard.who(on, is ? "Turn on the app lock" : "Turn off the app lock", ok -> {
                    if (ok) on.keep("lock", is);
                    else lock[0].set(!is);
                });
            });
        Toggle.line(a, R.drawable.i_shot, "Allow screenshots", "The screens with your key always block screenshots", on.kept("shots", true),
            is -> on.keep("shots", is));
        int days = s.optInt("seal_days");
        Look.line(a, R.drawable.i_old, "Lock old messages", span(days), Look.small(on, R.drawable.i_next, R.color.dim), () -> old(on, days));
        int sealed = s.optInt("sealed"), open = s.optInt("shown");
        if (open > 0) Look.line(a, R.drawable.i_close, "Lock older messages", open + (open == 1 ? " is" : " are") + " open now.", null,
            () -> on.command("close-old"));
        else if (sealed > 0) Look.line(a, R.drawable.i_search, "Open older messages", sealed + (sealed == 1 ? " is" : " are") + " locked. "
            + "Your key unlocks them for ten minutes.", null, () -> open(on));

        Look.heading(in, "This phone", 26);
        LinearLayout b = Look.card(in, 0);
        Look.line(b, R.drawable.i_bell, "Receive messages", Stay.name(on), Look.small(on, R.drawable.i_next, R.color.dim), () -> Stay.choose(on));
        if (Stay.mode(on) != Stay.OFF) Look.line(b, R.drawable.i_chat, "Notifications show", Stay.says(on), Look.small(on, R.drawable.i_next, R.color.dim),
            () -> Stay.show(on));
        Look.line(b, R.drawable.i_call, "Calls", "Privacy, data use and ringing", Look.small(on, R.drawable.i_next, R.color.dim),
            () -> Calls.choose(on));
        Look.line(b, R.drawable.i_clock, "Recent calls", null, Look.small(on, R.drawable.i_next, R.color.dim), () -> on.push(new Recent(on)));
        Look.line(b, R.drawable.k_keys, "Keyboard", on.board.ours() ? "Allodial" : "The phone’s own", Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new Keyboard(on)));
        Look.line(b, R.drawable.i_storage, "Storage", "Manage storage by chat", Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new Storage(on, 0)));
        Look.line(b, R.drawable.i_server, "Server", (Server.is(on, s.optString("host")) ? "Allodial" : s.optString("host")) + (s.optBoolean("online") ? "" : ", not connected"),
            Look.small(on, R.drawable.i_next, R.color.dim), () -> People.host(on));
        boolean words = s.optBoolean("own") && !s.optBoolean("signer");
        if (words) for (String app : ForApp.ALL) if (org.avilalabs.allodialhandover.Kin.is(on, app)) Look.line(b, R.drawable.key, ForApp.title(app), ForApp.now(on, app), Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new ForApp(on, app)));
        if (words) {
            First.Kind k = First.kind(on, on.kept("kind", "used"));
            Look.line(b, R.drawable.key, First.ofKinds(on, "title"), k.title(), Look.small(on, R.drawable.i_next, R.color.dim), () -> on.push(new Kind(on, k)));
        }
        Look.line(b, R.drawable.i_info, "Good to know", null, Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new People.Limits(on)));

        TextView t = say(in, s.optBoolean("own") ? "You are " + s.optString("name") + ". If you lose this phone, you can restore your "
            + "contacts with your key" + (Server.is(on, s.optString("host")) ? "." : " and the server code.") : "You are " + s.optString("name") + ", with set of words " + (s.optInt("person") + 1) + ", "
            + switch (s.optInt("generation")) {
                case 0 -> "never replaced";
                case 1 -> "replaced once";
                default -> "replaced " + s.optInt("generation") + " times";
            } + ". You\'ll need both to set up a new phone.", 22);
        t.setTextSize(14);
        t.setTextColor(on.getColor(R.color.dim));
        t.setPadding(Look.dp(on, 4), 0, 0, 0);
    }

    /** Where the key was made, and what is better in the long run. */
    private static final class Kind extends Page {
        private final First.Kind k;

        Kind(MainActivity on, First.Kind k) {
            super(on);
            this.k = k;
        }

        @Override View make() {
            LinearLayout c = plain(First.ofKinds(on, "title"));
            Look.heading(c, k.title(), 14);
            say(c, k.text() + (k.later().isEmpty() ? "" : " " + k.later()), 8);
            say(c, "Keep it on paper. " + First.asked(on), 8);
            Look.heading(c, First.ofKinds(on, "what"), 26);
            Start.about(c);
            return Look.scroll(c);
        }
    }

    private static String span(int days) { return days == 0 ? "Never" : days == 365 ? "After a year" : days == 1 ? "After a day" : "After " + days + " days"; }

    static void open(MainActivity on) { on.act(() -> Core.json("open-old"), on::fresh); }

    private static void old(MainActivity on, int now) {
        Sheet s = new Sheet(on, "Lock old messages");
        Look.add(s.in, Look.text(on, "Older messages are locked on this phone until you unlock them with your key. If someone gets into "
            + "your phone, they can only read what isn’t locked.", 15, R.color.mid), 8);
        for (int d : new int[] {30, 365, 0}) s.choice(span(d), d == now, () -> on.command("seal-days", d));
    }
}
