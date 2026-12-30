package org.avilalabs.allodialmessages;

import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.function.IntFunction;
import org.avilalabs.allodialkeyboard.Inside;

/** Which keyboard there is in this app, how it writes, and what it has learned. */
final class Keyboard extends Page {
    private FrameLayout all;
    /** Somebody came here from another app, by holding the comma there. */
    boolean outside;
    private String shown;
    /** Android's list was opened to switch it off. */
    private boolean off;

    Keyboard(MainActivity on) { super(on); }

    @Override String tag() { return "keyboard"; }

    @Override View make() {
        all = new FrameLayout(on);
        fill();
        return all;
    }

    /** Android's own pages can have changed something. */
    void fresh() {
        if (off && Offer.spread(on) == 0) Offer.listed(on, false);
        off = false;
        if (shown != null && !shown.equals(now())) fill();
    }

    /** Android needs a moment until its list shows that something was switched off. */
    @Override void settled() {
        fresh();
        all.postDelayed(this::fresh, 500);
    }

    private String now() { return Offer.spread(on) + Offer.name(on); }

    private void fill() {
        View was = all.getChildAt(0);
        int y = was == null ? 0 : was.getScrollY();
        all.removeAllViews();
        LinearLayout c = plain("Keyboard");
        View s = Look.scroll(c);
        all.addView(s);
        if (y > 0) s.post(() -> s.scrollTo(0, y));
        boolean ours = on.board.ours();
        int spread = Offer.spread(on);
        shown = now();
        LinearLayout k = Look.card(c, 18);
        choice(k, "Allodial", spread == 2 ? "Used in Messages and your other apps" : "Used only in Messages, so your phone’s keyboard "
            + "doesn’t see your messages",
            ours, Board.OURS);
        choice(k, "The phone’s own", "It can see what you type here", !ours, Board.PHONES);
        String why = on.board.chosen() == Board.AUTO ? on.board.why() : null;
        if (why != null) say(c, why, 12);
        if (!ours) {
            k = Look.card(c, 22);
            money(k);
            learned(k);
            phone(c, spread);
            return;
        }
        TextView t = say(c, "For voice typing or GIFs, hold the comma and slide to the small keyboard. That switches to your phone’s "
            + "keyboard once.", 14);
        t.setTextSize(14);
        t.setTextColor(on.getColor(R.color.dim));
        t.setPadding(Look.dp(on, 4), 0, 0, 0);

        Look.heading(c, "What it learns", 26);
        k = Look.card(c, 0);
        flip(k, "Learn from what you type", "Never saves numbers, words that could be a key, or anything from a chat with disappearing "
            + "messages", "learn", true);
        learned(k);

        Look.heading(c, "Writing", 26);
        k = Look.card(c, 0);
        turn(k, "Correct words", "correct", 2, new int[] {0, 1, 2}, i -> new String[] {"Never", "Only when it’s confident", "Yes"}[i]);
        flip(k, "Swipe typing", "Slide your finger across the letters of a word", "glide", true);
        flip(k, "Offer words", "Space picks the one in the middle", "strip", true);
        flip(k, "Auto-capitalize", null, "caps", true);
        flip(k, "Double space for a period", null, "period", true);

        Look.heading(c, "Keys", 26);
        k = Look.card(c, 0);
        String[] grounds = Inside.grounds();
        int[] each = new int[grounds.length];
        for (int i = 0; i < each.length; i++) each[i] = i;
        turn(k, "Background color", "tint", 0, each, i -> grounds[Math.min(i, grounds.length - 1)]);
        turn(k, "Height", "height", 100, new int[] {80, 90, 100, 110, 120, 130}, i -> i + " %");
        turn(k, "Width", "hand", 0, new int[] {0, 1, 2}, i -> new String[] {"Full", "Left-handed", "Right-handed"}[i]);
        flip(k, "Number row", "Always show numbers above the letters", "digits", false);
        money(k);
        flip(k, "Pop-up on key press", null, "preview", true);
        flip(k, "Show long-press symbols", "In the corner of each key", "hints", false);
        turn(k, "Buzz", "buzz", -1, new int[] {-1, 0, 20, 40, 60, 80, 100}, i -> i < 0 ? "Same as phone" : i == 0 ? "None" : i + " %");
        flip(k, "Sound", null, "sound", false);
        turn(k, "Long-press delay", "hold", 300, new int[] {200, 250, 300, 400, 500}, i -> i + " ms");

        phone(c, spread);
    }

    // -- in other apps

    private void phone(LinearLayout c, int spread) {
        Look.heading(c, "On this phone", 26);
        LinearLayout k = Look.card(c, 0);
        View r = Look.line(k, 0, "Phone keyboard", Offer.name(on),
            spread == 2 ? Look.small(on, R.drawable.i_check, R.color.accent) : Look.small(on, R.drawable.i_next, R.color.dim),
            spread == 2 ? null : () -> on.push(new Offer(on, Offer.STEPS)));
        r.setSelected(spread == 2);
        if (spread == 2) Look.line(k, 0, "Use another keyboard", "Choose from the keyboards on your phone",
            Look.small(on, R.drawable.i_next, R.color.dim), () -> on.board.pick());
        if (spread > 0) Look.line(k, 0, "Turn off for other apps", "You’ll still have it in Messages", Look.small(on, R.drawable.i_next, R.color.dim), () -> {
            off = true;
            Offer.androids(on);
        });
    }

    /** Two dollar signs are for those whose keyboard has no ₿, and nobody who chose another sign wants them changed. */
    private void money(LinearLayout k) {
        String[] all = Inside.money();
        int[] each = new int[all.length];
        for (int i = 0; i < each.length; i++) each[i] = i;
        turn(k, "Currency symbol", "money", 0, each, i -> i == 0 ? all[0] + ". Typing $$ also gives you ₿." : all[i]);
    }

    private void learned(LinearLayout k) {
        Look.line(k, 0, "Learned words", "Stored encrypted on this phone", Look.small(on, R.drawable.i_next, R.color.dim),
            () -> on.push(new Learned(on)));
    }

    private void choice(LinearLayout k, String words, String more, boolean is, int which) {
        View r = Look.line(k, 0, words, more, is ? Look.small(on, R.drawable.i_check, R.color.accent) : null, () -> {
            on.board.choose(which);
            fill();
        });
        r.setSelected(is);
    }

    private void flip(LinearLayout k, String words, String more, String what, boolean or) {
        Toggle.line(k, 0, words, more, Inside.is(on, what, or), is -> Inside.put(on, what, is));
    }

    /** Each press goes on to the next. */
    private void turn(LinearLayout k, String words, String what, int or, int[] all, IntFunction<String> name) {
        Look.line(k, 0, words, name.apply(Inside.number(on, what, or)), null, () -> {
            int is = Inside.number(on, what, or), at = 0;
            for (int i = 0; i < all.length; i++) if (all[i] == is) at = i + 1;
            is = all[at % all.length];
            Inside.put(on, what, is);
            if (what.equals("buzz")) on.board.inside().buzz();
            fill();
        });
    }

    /** What the keyboard knows of this person. */
    static final class Learned extends Page {
        private FrameLayout all;

        Learned(MainActivity on) { super(on); }

        @Override View make() {
            all = new FrameLayout(on);
            fill();
            return all;
        }

        private void fill() {
            Inside b = on.board.inside();
            // Opened before the file was read, it would say that there is nothing.
            if (b.busy()) all.postDelayed(() -> { if (all.isAttachedToWindow()) fill(); }, 150);
            all.removeAllViews();
            LinearLayout c = plain("Learned words");
            all.addView(Look.scroll(c));
            say(c, "This is stored in an encrypted file on this phone.", 12);
            if (!b.fine()) {
                TextView t = say(c, "The file can’t be opened, so the keyboard has stopped learning. Delete it to start over.", 10);
                t.setTextColor(on.getColor(R.color.red));
            }
            int touches = 0, pairs = 0, used = 0;
            for (String l : b.all().split("\n")) {
                if (l.startsWith("touch ")) touches += Math.round(Float.parseFloat(l.split(" ")[2]));
                if (l.startsWith("pair ")) pairs++;
                if (l.startsWith("used ")) used++;
            }
            LinearLayout k = Look.card(c, 18);
            Look.line(k, 0, "Where you tap", touches == 0 ? "Nothing yet" : "From " + touches + " touches", null, null);
            Look.line(k, 0, "Words you use", used + " of them, and " + pairs + " word pairs", null, null);
            String[] own = b.words();
            Look.heading(c, own.length == 0 ? "Your words" : "Your words. Tap one to remove it", 26);
            k = Look.card(c, 0);
            if (own.length == 0) Look.line(k, 0, "None yet", "New words are saved after you use them twice.", null, null);
            for (String l : own) {
                String[] t = l.split("\t");
                boolean kept = t[0].startsWith("+");
                int n = Math.round(Float.parseFloat(t[0].substring(kept ? 1 : 0)));
                Look.line(k, 0, t[1], (n == 1 ? "Once" : n + " times") + (kept ? ", kept as typed" : ""), null, () -> {
                    b.forget(t[1]);
                    fill();
                });
            }
            Look.add(c, Look.pill(on, Look.SOFT, "Delete all", () -> {
                Sheet s = new Sheet(on, "Delete learned words?");
                Look.add(s.in, Look.text(on, "The keyboard starts over from scratch. This can’t be undone.", 15, R.color.mid), 8);
                Look.add(s.in, Look.pill(on, Look.FULL, "Delete", () -> {
                    s.close();
                    b.delete();
                    fill();
                }), 18);
                Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
            }), 26);
        }
    }
}
