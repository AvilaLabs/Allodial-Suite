package org.avilalabs.allodialmessages;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Settings.Secure;
import android.view.View;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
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
    private int spread = -1;

    Keyboard(MainActivity on) { super(on); }

    @Override String tag() { return "keyboard"; }

    @Override View make() {
        all = new FrameLayout(on);
        fill();
        return all;
    }

    /** Android's own pages can have changed something. */
    void fresh() { if (spread >= 0 && spread != spread()) fill(); }

    private void fill() {
        View was = all.getChildAt(0);
        int y = was == null ? 0 : was.getScrollY();
        all.removeAllViews();
        LinearLayout c = plain("Keyboard");
        View s = Look.scroll(c);
        all.addView(s);
        if (y > 0) s.post(() -> s.scrollTo(0, y));
        boolean ours = on.board.ours();
        spread = spread();
        LinearLayout k = Look.card(c, 18);
        choice(k, "Allodial", spread == 2 ? "In Messages and in your other apps." : "Only in Messages. Your phone's keyboard then doesn't see what you write here.",
            ours, Board.OURS);
        choice(k, "The phone's own", "The one you have in other apps. It sees what you write here.", !ours, Board.PHONES);
        String why = on.board.chosen() == Board.AUTO ? on.board.why() : null;
        if (why != null) say(c, why, 12);
        if (!ours) {
            k = Look.card(c, 22);
            money(k);
            learned(k);
            return;
        }
        TextView t = say(c, "Voice typing and GIFs are only in your phone's own. Hold the comma and slide to the small keyboard to have it once.", 14);
        t.setTextSize(14);
        t.setTextColor(on.getColor(R.color.dim));
        t.setPadding(Look.dp(on, 4), 0, 0, 0);

        Look.heading(c, "What it learns", 26);
        k = Look.card(c, 0);
        flip(k, "Learn from what you write", "Never where messages disappear, never numbers, and never words that could be a key.", "learn", true);
        learned(k);

        Look.heading(c, "Writing", 26);
        k = Look.card(c, 0);
        turn(k, "Correct words", "correct", 2, new int[] {0, 1, 2}, i -> new String[] {"Never", "Only when it is nearly sure", "Yes"}[i]);
        flip(k, "Glide over the letters", "Draw a line through the letters of a word.", "glide", true);
        flip(k, "Offer words", "Three of them over the keys. A space takes the one in the middle.", "strip", true);
        flip(k, "Capital letters by themselves", null, "caps", true);
        flip(k, "Two spaces make a period", null, "period", true);

        Look.heading(c, "Keys", 26);
        k = Look.card(c, 0);
        String[] grounds = Inside.grounds();
        int[] each = new int[grounds.length];
        for (int i = 0; i < each.length; i++) each[i] = i;
        turn(k, "Color of the ground", "tint", 0, each, i -> grounds[Math.min(i, grounds.length - 1)]);
        turn(k, "Height", "height", 100, new int[] {80, 90, 100, 110, 120, 130}, i -> i + " %");
        turn(k, "Width", "hand", 0, new int[] {0, 1, 2}, i -> new String[] {"Full", "For the left hand", "For the right hand"}[i]);
        flip(k, "Row of digits", "Over the letters, all the time.", "digits", false);
        money(k);
        flip(k, "Show the key over the finger", null, "preview", true);
        flip(k, "Small signs on the letters", "What you get when you hold one.", "hints", false);
        turn(k, "Buzz", "buzz", -1, new int[] {-1, 0, 20, 40, 60, 80, 100}, i -> i < 0 ? "As the phone does" : i == 0 ? "None" : i + " %");
        flip(k, "Sound", null, "sound", false);
        turn(k, "Hold a key for", "hold", 300, new int[] {200, 250, 300, 400, 500}, i -> i + " ms");

        k = Look.card(c, 26);
        Look.line(k, 0, "Use it in other apps too", new String[] {"Off. Android asks you before it allows that.", "Android allows it. Press to choose it.",
            "On. Press to choose another one."}[spread], Look.small(on, R.drawable.i_next, R.color.dim), this::elsewhere);
    }

    // -- in other apps

    private InputMethodManager all() { return on.getSystemService(InputMethodManager.class); }

    /** 0 not at all, 1 Android allows it, 2 it is the one of the whole phone. */
    private int spread() {
        boolean may = false;
        for (InputMethodInfo i : all().getEnabledInputMethodList()) may |= i.getPackageName().equals(on.getPackageName());
        String is = Secure.getString(on.getContentResolver(), Secure.DEFAULT_INPUT_METHOD);
        return !may ? 0 : is != null && is.startsWith(on.getPackageName() + "/") ? 2 : 1;
    }

    private void elsewhere() {
        if (spread() > 0) {
            on.board.pick();
            return;
        }
        Sheet s = new Sheet(on, "Use it in other apps too");
        Look.add(s.in, Look.text(on, "Android asks you to switch on \"Allodial Keyboard\", and warns that a keyboard sees everything you type. This one sends "
            + "nothing. But it is part of Messages, and Messages can use the internet. The separate app Allodial Keyboard can't, so it is the "
            + "safer one for this.", 15, R.color.mid), 8);
        Look.add(s.in, Look.pill(on, Look.FULL, "Open Android's settings", () -> {
            s.close();
            // Until now, Android doesn't list it anywhere.
            on.getPackageManager().setComponentEnabledSetting(new ComponentName(on, "org.avilalabs.allodialkeyboard.Service"),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            on.startActivity(new Intent(android.provider.Settings.ACTION_INPUT_METHOD_SETTINGS));
        }), 18);
        Look.add(s.in, Look.pill(on, Look.PLAIN, "Cancel", s::close), 4);
    }

    /** Two dollar signs are for those whose keyboard has no ₿, and nobody who chose another sign wants them changed. */
    private void money(LinearLayout k) {
        String[] all = Inside.money();
        int[] each = new int[all.length];
        for (int i = 0; i < each.length; i++) each[i] = i;
        turn(k, "Money sign", "money", 0, each, i -> i == 0 ? all[0] + ". Two dollar signs in a row become it too." : all[i]);
    }

    private void learned(LinearLayout k) {
        Look.line(k, 0, "What it has learned", "It stays on this phone, sealed. Look at it, or delete it.", Look.small(on, R.drawable.i_next, R.color.dim),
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
            LinearLayout c = plain("What it has learned");
            all.addView(Look.scroll(c));
            say(c, "All of this is in one sealed file in the storage of Messages. Only this phone's key store can work out the key to it.", 12);
            if (!b.fine()) {
                TextView t = say(c, "The file can't be used, so nothing is learned now. If you delete it, it begins anew.", 10);
                t.setTextColor(on.getColor(R.color.red));
            }
            int touches = 0, pairs = 0, used = 0;
            for (String l : b.all().split("\n")) {
                if (l.startsWith("touch ")) touches += Math.round(Float.parseFloat(l.split(" ")[2]));
                if (l.startsWith("pair ")) pairs++;
                if (l.startsWith("used ")) used++;
            }
            LinearLayout k = Look.card(c, 18);
            Look.line(k, 0, "Where your fingers land", touches == 0 ? "Nothing yet" : "From " + touches + " touches", null, null);
            Look.line(k, 0, "Words you use", used + " of them, and " + pairs + " pairs of words that follow each other", null, null);
            String[] own = b.words();
            Look.heading(c, own.length == 0 ? "Words of your own" : "Words of your own, press one to forget it", 26);
            k = Look.card(c, 0);
            if (own.length == 0) Look.line(k, 0, "None yet", "A name or another word that the keyboard doesn't know is kept once you used it twice.", null, null);
            for (String l : own) {
                String[] t = l.split("\t");
                boolean kept = t[0].startsWith("+");
                int n = Math.round(Float.parseFloat(t[0].substring(kept ? 1 : 0)));
                Look.line(k, 0, t[1], (n == 1 ? "Once" : n + " times") + (kept ? ", and you wanted it like this" : ""), null, () -> {
                    b.forget(t[1]);
                    fill();
                });
            }
            Look.add(c, Look.pill(on, Look.SOFT, "Delete all of it", () -> {
                Sheet s = new Sheet(on, "Delete what it has learned?");
                Look.add(s.in, Look.text(on, "The keyboard begins anew, as on the first day. This can't be undone.", 15, R.color.mid), 8);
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
