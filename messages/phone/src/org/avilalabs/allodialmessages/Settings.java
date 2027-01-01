package org.avilalabs.allodialmessages;

import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.avilalabs.allodialhandover.Kin;
import org.json.JSONException;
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
            + s.optString("face") + s.optBoolean("online") + on.kept("lock", false) + on.kept("shots", true) + Stay.name(on) + Stay.says(on)
            + on.board.ours() + ForApp.now(on, Kin.DRIVE) + ForApp.now(on, Kin.PAY);
        if (now.equals(shown)) return;
        shown = now;
        c.removeAllViews();
        LinearLayout in = plain("Settings");
        c.addView(in);

        GroupNew.person(Look.card(in, 22), me(s), s.optString("name"), "Your name and picture", Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new You(on)));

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
        if (s.optBoolean("own")) Look.line(b, R.drawable.i_shield, "If you lose this phone", null, Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new Lost(on)));
        Look.line(b, R.drawable.i_info, "Good to know", null, Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new People.Limits(on)));

        if (s.optBoolean("own")) return;
        TextView t = say(in, "You are " + s.optString("name") + ", with set of words " + (s.optInt("person") + 1) + ", "
            + switch (s.optInt("generation")) {
                case 0 -> "never replaced";
                case 1 -> "replaced once";
                default -> "replaced " + s.optInt("generation") + " times";
            } + ". You’ll need both to set up a new phone.", 22);
        t.setTextSize(14);
        t.setTextColor(on.getColor(R.color.dim));
        t.setPadding(Look.dp(on, 4), 0, 0, 0);
    }

    /** Our own face, as the others have it. */
    private static JSONObject me(JSONObject s) {
        try {
            return new JSONObject().put("n", 0).put("name", s.optString("name")).put("face", s.optString("face"));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The name and picture that our contacts see. */
    private static final class You extends Page {
        /** What was chosen here and isn't saved. An empty one takes the picture away. */
        private byte[] picture;
        private boolean has;
        private Face face;

        You(MainActivity on) { super(on); }

        @Override View make() {
            JSONObject s = on.state();
            LinearLayout c = plain("You");
            face = new Face(on);
            face.set(me(s));
            has = !s.optString("face").isEmpty();
            face.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            face.setContentDescription("Change the picture");
            face.setAccessibilityDelegate(Look.BUTTON);
            EditText name = Look.field(on, "Your name", false);
            name.setSingleLine();
            name.setText(s.optString("name"));
            face.setOnClickListener(v -> picture(name));
            GroupNew.big(on, c, face);
            ((LinearLayout.LayoutParams) face.getLayoutParams()).topMargin = Look.dp(on, 18);
            Look.add(c, name, 22);
            TextView note = say(c, "Only people you’ve added can see these.", 10);
            note.setTextSize(14);
            note.setTextColor(on.getColor(R.color.dim));
            Look.add(c, Look.pill(on, Look.FULL, "Save", () -> {
                String as = name.getText().toString().trim();
                if (as.isEmpty()) return;
                on.act(() -> Core.run("set-me", as, picture == null ? 1 : 0, picture == null ? new byte[0] : picture), r -> {
                    on.tell("Saved.");
                    on.back();
                }, on::tell);
            }), 22);
            return Look.scroll(c);
        }

        /** As on the page of a group, and right away to the photos while there is none. */
        private void picture(EditText name) {
            Runnable choose = () -> Pictures.choose(on, u -> Pictures.small(on, u, (b, bytes) -> {
                picture = bytes;
                has = true;
                face.show(b);
            }));
            if (!has) {
                choose.run();
                return;
            }
            Sheet s = new Sheet(on, null);
            Look.add(s.in, Look.pill(on, Look.SOFT, "Choose an image", () -> {
                s.close();
                choose.run();
            }), 0);
            Look.add(s.in, Look.pill(on, Look.PLAIN, "Remove photo", () -> {
                s.close();
                picture = new byte[0];
                has = false;
                String as = name.getText().toString().trim();
                try {
                    face.set(new JSONObject().put("n", 0).put("name", as.isEmpty() ? on.state().optString("name") : as));
                } catch (JSONException e) {
                    throw new IllegalStateException(e);
                }
            }), 4);
        }
    }

    /** What to do then. */
    private static final class Lost extends Page {
        Lost(MainActivity on) { super(on); }

        @Override View make() {
            JSONObject s = on.state();
            LinearLayout c = plain("If you lose this phone");
            say(c, "Install Messages on another phone, tap “I’ve used an Allodial app before”, and " + (s.optBoolean("signer") ? "use your signing device"
                : "enter your " + on.number("words", 12) + " words") + ".", 14);
            say(c, "Your contacts and groups come back, and the lost phone is signed out. Your messages don’t come back. They were only on that phone.", 14);
            say(c, "If someone else may have it, do this soon. The app asks when you lost it.", 14);
            if (!Server.is(on, s.optString("host"))) say(c, "You’ll also need your server code.", 14);
            return Look.scroll(c);
        }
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
