package org.avilalabs.allodialmessages;

import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.avilalabs.allodialhandover.Ask;
import org.avilalabs.allodialhandover.Kin;
import org.avilalabs.allodialhandover.Part;
import org.avilalabs.allodialhandover.Rust;
import org.avilalabs.allodialhandover.Same;

/** What Messages keeps for another app of ours, so that nobody types the words again there (docs/WELCOME.md section 6). */
final class ForApp extends Page {
    static final List<String> ALL = List.of(Kin.DRIVE, Kin.PAY);

    private final String app, name;
    private FrameLayout all;

    ForApp(MainActivity on, String app) {
        super(on);
        this.app = app;
        name = Kin.called(app);
    }

    static boolean can(MainActivity on) { return Part.can(on); }

    static String title(String app) { return Kin.called(app) + " and this key"; }

    static String lock(String app) {
        return "This phone has no screen lock, so nothing is kept for " + Kin.called(app) + ", whatever you choose. Set one in Android's settings first.";
    }

    static String[] names(String app) { return new String[] {"Keep a part for " + Kin.called(app), "Keep nothing", "Another key for " + Kin.called(app)}; }

    static String[] says(String app) {
        return new String[] {"If you install it, it opens with this key, and you don't type it. This is how it is if you choose nothing.",
            Kin.called(app) + " asks for your key. Messages has nothing on this phone with which somebody could "
                + (app.equals(Kin.PAY) ? "spend what you have in Pay." : "open your files or share as you."),
            "Nobody can tell that the two belong to one person, not even with both keys. You have a second paper to look after."};
    }

    /** How it is now, in a few words. */
    static String now(MainActivity on, String app) {
        return Part.is(on, app) ? "A part is kept for it" : Part.choice(on, app) == Part.ANOTHER ? Kin.called(app) + " gets another key" : "Nothing is kept for it";
    }

    /** What the others need, for when somebody installs them. It can only be made as long as the words are here. */
    static void keep(MainActivity on, String words) {
        for (String app : ALL) keep(on, app, words);
    }

    private static boolean keep(MainActivity on, String app, String words) {
        byte[] part = Give.RUST.run(Rust.of(app), words.getBytes(StandardCharsets.UTF_8), new byte[0]);
        boolean is = Part.keep(on, app, Give.RUST, part);
        if (part != null) java.util.Arrays.fill(part, (byte) 0);
        return is;
    }

    @Override View make() {
        all = new FrameLayout(on);
        fill();
        return all;
    }

    private void fill() {
        all.removeAllViews();
        LinearLayout c = plain(title(app));
        all.addView(Look.scroll(c));
        boolean is = Part.is(on, app);
        int choice = Part.choice(on, app);
        say(c, !can(on) ? lock(app) : is ? "There is a part for " + name + ". It's sealed, and opens with your fingerprint or your screen lock. With it, "
            + (app.equals(Kin.PAY) ? "Pay can spend what you have there, and talk to people as you. " : "Drive can open and change your files, and share as you. ")
            + "It's deleted as soon as " + name + " has it." : choice != Part.KEEP ? "There is no part for " + name + "."
            : on.kept("kind", "used").equals("given") ? "There is no part for " + name + ". This app got its key from another one and has never seen your words, so it couldn't make any."
            : "There is no part for " + name + " now. " + name + " has it already, or it couldn't be kept when you typed your key.", 12);
        LinearLayout k = Look.card(c, 18);
        for (int i = 0; i < 3; i++) {
            int n = i;
            boolean on1 = i == Part.KEEP ? is : !is && choice == i;
            View r = Look.line(k, 0, names(app)[i], says(app)[i], on1 ? Look.small(on, R.drawable.i_check, R.color.accent) : null, () -> choose(n));
            r.setSelected(on1);
        }
        if (!Same.shown(on) || !Kin.is(on, app)) return;
        LinearLayout p = Look.card(c, 18);
        Toggle[] t = {null};
        t[0] = Toggle.line(p, 0, "Both show the same people", "Whoever you add in Messages shows up in " + name + ", and the other way round. Turning it off ends that at once. Whoever is in "
            + name + " by then stays there.", Same.is(on, app), yes -> {
                if (!yes) Same.stop(on, app);
                else Ask.people(on, app, why -> {
                    t[0].set(why == Ask.YES);
                    if (why == Ask.NONE) on.tell(name + " isn't set up yet, or it can't tell whether it has the same key.");
                    else if (why == Ask.UPDATE) on.tell(update(name));
                    else if (why == Ask.WRONG) on.tell(name + "'s answer can't be read.");
                });
            });
    }

    static String update(String name) { return name + " and Messages are from different versions, so update both and try again."; }

    private void choose(int what) {
        if (what == Part.KEEP) {
            if (Part.is(on, app)) return;
            if (can(on)) type();
            else on.tell("Set a screen lock in Android's settings first.");
            return;
        }
        Part.choose(on, app, what);
        fill();
    }

    /** The app doesn't have the words any more, so they are needed once to make the part. */
    private void type() {
        Sheet s = new Sheet(on, "Type your key once");
        Look.add(s.in, Look.text(on, "The app has forgotten it, and the part for " + name + " can only be made from it. It forgets it again right after.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Type it", () -> {
            s.close();
            Typing.ready(on, () -> on.push(new Type(on, this)));
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    /** The letters of the app, as on the first start. */
    private static final class Type extends Page {
        private final ForApp from;
        private boolean busy;

        Type(MainActivity on, ForApp from) {
            super(on);
            this.from = from;
        }

        @Override boolean secret() { return true; }

        @Override View make() {
            LinearLayout c = plain("Type your key");
            say(c, First.asked(on), 8);
            TextView hint = say(c, "", 8);
            hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
            Typing[] t = {null};
            TextView[] go = {null};
            t[0] = new Typing(on, null, () -> {
                int n = t[0].words().size();
                hint.setText(n == 0 ? "" : n < 12 ? n + " of 12" : "");
                if (go[0] == null) return;
                ready(go[0], n == 12 || n == 24);
                if (n == 12 || n == 24) Typing.reach(go[0]);
            });
            Start.whole(c, t[0]);
            go[0] = Look.add(c, Look.pill(on, Look.FULL, names(from.app)[Part.KEEP], () -> {
                if (busy) return;
                busy = true;
                String words = String.join(" ", t[0].words());
                on.act(() -> {
                    try {
                        Core.run("mine", words);
                        Part.choose(on, from.app, Part.KEEP);
                        return ForApp.keep(on, from.app, words) ? ""
                            : "The phone's key store doesn't work.";
                    } catch (Core.Problem e) {
                        return e.getMessage();
                    }
                }, wrong -> {
                    busy = false;
                    if (!wrong.isEmpty()) {
                        hint.setText(Character.toUpperCase(wrong.charAt(0)) + wrong.substring(1) + (wrong.endsWith(".") ? "" : "."));
                        return;
                    }
                    on.pop();
                    from.fill();
                });
            }), 14);
            ready(go[0], false);
            return Look.scroll(c);
        }

        private static void ready(TextView v, boolean is) {
            v.setEnabled(is);
            v.setAlpha(is ? 1 : .4f);
        }
    }
}
