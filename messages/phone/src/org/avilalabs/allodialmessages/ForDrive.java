package org.avilalabs.allodialmessages;

import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.avilalabs.allodialhandover.Part;
import org.avilalabs.allodialhandover.Rust;

/** What Messages keeps for Drive, so that nobody types the words again there (docs/WELCOME.md section 6). */
final class ForDrive extends Page {
    static final String TITLE = "Drive and this key";
    static final String LOCK = "This phone has no screen lock, so nothing is kept for Drive, whatever you choose. Set one in Android's settings first.";
    static final String[] NAMES = {"Keep a part for Drive", "Keep nothing", "Another key for Drive"};
    static final String[] SAYS = {
        "If you install it, it opens with this key, and you don't type it. This is how it is if you choose nothing.",
        "Drive asks for your key. Messages has nothing on this phone with which somebody could open your files.",
        "Nobody can tell that the two belong to one person, not even with both keys. You have a second paper to look after."};

    private FrameLayout all;

    ForDrive(MainActivity on) { super(on); }

    static boolean can(MainActivity on) { return Part.can(on); }

    /** How it is now, in a few words. */
    static String now(MainActivity on) { return Part.is(on) ? "A part is kept for it" : Part.choice(on) == Part.ANOTHER ? "Drive gets another key" : "Nothing is kept for it"; }

    @Override View make() {
        all = new FrameLayout(on);
        fill();
        return all;
    }

    private void fill() {
        all.removeAllViews();
        LinearLayout c = plain(TITLE);
        all.addView(Look.scroll(c));
        boolean is = Part.is(on);
        int choice = Part.choice(on);
        say(c, !can(on) ? LOCK : is ? "There is a part for Drive. It's sealed, and opens with your fingerprint or your screen lock. With it, Drive can open and change your files. "
            + "It's deleted as soon as Drive has it." : choice == Part.KEEP ? "There is no part for Drive now. Drive has it already, or it couldn't be kept when you typed your key."
            : "There is no part for Drive.", 12);
        LinearLayout k = Look.card(c, 18);
        for (int i = 0; i < 3; i++) {
            int n = i;
            boolean on1 = i == Part.KEEP ? is : !is && choice == i;
            View r = Look.line(k, 0, NAMES[i], SAYS[i], on1 ? Look.small(on, R.drawable.i_check, R.color.accent) : null, () -> choose(n));
            r.setSelected(on1);
        }
    }

    private void choose(int what) {
        if (what == Part.KEEP) {
            if (Part.is(on)) return;
            if (can(on)) type();
            else on.tell("Set a screen lock in Android's settings first.");
            return;
        }
        Part.choose(on, what);
        fill();
    }

    /** The app doesn't have the words any more, so they are needed once to make the part. */
    private void type() {
        Sheet s = new Sheet(on, "Type your key once");
        Look.add(s.in, Look.text(on, "The app has forgotten it, and the part for Drive can only be made from it. It forgets it again right after.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Type it", () -> {
            s.close();
            Typing.ready(on, () -> on.push(new Type(on, this)));
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    /** The letters of the app, as on the first start. */
    private static final class Type extends Page {
        private final ForDrive from;
        private boolean busy;

        Type(MainActivity on, ForDrive from) {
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
            go[0] = Look.add(c, Look.pill(on, Look.FULL, "Keep a part for Drive", () -> {
                if (busy) return;
                busy = true;
                String words = String.join(" ", t[0].words());
                on.act(() -> {
                    try {
                        Core.run("mine", words);
                        Part.choose(on, Part.KEEP);
                        return Part.keep(on, Give.RUST, Give.RUST.run(Rust.DRIVE, words.getBytes(java.nio.charset.StandardCharsets.UTF_8), new byte[0])) ? ""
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
