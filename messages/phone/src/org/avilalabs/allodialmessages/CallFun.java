package org.avilalabs.allodialmessages;

import android.graphics.RectF;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What two people do together during a call. One button opens a sheet with all of it, above the other buttons. Each thing is only there if the
 * other one's app knows it.
 */
final class CallFun {
    /** The kinds, as in calls/src/small.rs. */
    static final int REACTION = 1;
    private static final int CLOSED = 0, SHEET = 1, REACT = 2;
    private static final int[] SENT = {Sky.HEART, Sky.BALLOONS, Sky.CONFETTI, Sky.FIREWORKS};
    private static final int[] SIGNS = {R.drawable.i_r_heart, R.drawable.i_r_balloon, R.drawable.i_r_confetti, R.drawable.i_r_firework};
    private static final String[] NAMES = {"a heart", "balloons", "confetti", "fireworks"};

    private final CallPage on;
    /** Up to three reactions over the pictures. */
    final Sky[] skies = new Sky[3];
    /** The sheet, or what was chosen from it. */
    final LinearLayout tray;
    /** A reaction in words, where nothing shall move. */
    final TextView words;
    private JSONObject s = new JSONObject();
    private int open = CLOSED;
    private String built = "";
    private final Runnable gone;

    CallFun(CallPage on) {
        this.on = on;
        for (int i = 0; i < skies.length; i++) {
            skies[i] = new Sky(on);
            // The faces stay in view, also with all three at once.
            skies[i].dusk = .3f;
        }
        tray = Look.column(on);
        tray.setClickable(true);
        tray.setElevation(Look.dp(on, 6));
        tray.setVisibility(View.GONE);
        words = Look.weight(Look.text(on, "", 16, R.color.ink), 550);
        words.setGravity(Gravity.CENTER);
        words.setPadding(Look.dp(on, 18), Look.dp(on, 10), Look.dp(on, 18), Look.dp(on, 10));
        words.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, 22)));
        words.setVisibility(View.GONE);
        gone = () -> words.setVisibility(View.GONE);
    }

    boolean open() { return open != CLOSED; }

    boolean sheet() { return open == SHEET; }

    /** The button beside the others. */
    void tap() { opens(open == CLOSED ? SHEET : CLOSED); }

    void close() { opens(CLOSED); }

    /** The call has ended, or the page or the call isn't there to be looked at anymore. Nothing of it is kept. */
    void end() {
        close();
        for (Sky k : skies) k.stop();
        words.removeCallbacks(gone);
        words.setVisibility(View.GONE);
    }

    private boolean knows(int what) {
        JSONArray all = s.optJSONArray("knows");
        for (int i = 0; all != null && i < all.length(); i++) if (all.optInt(i) == what) return true;
        return false;
    }

    void call(JSONObject now) {
        s = now;
        boolean may = Calls.is("talking") && !s.optBoolean("held") && !s.optBoolean("their_held");
        if (!may || on.isSmall()) end();
        else if (open != CLOSED) build();
    }

    private void opens(int what) {
        if (open == what) return;
        open = what;
        built = "";
        if (what == CLOSED) {
            tray.removeAllViews();
            tray.setVisibility(View.GONE);
        } else build();
        on.funChanged();
    }

    private void build() {
        String is = open + " " + knows(REACTION);
        if (is.equals(built)) return;
        built = is;
        tray.removeAllViews();
        LinearLayout row = Look.row(on);
        row.setGravity(Gravity.CENTER);
        int pad = Look.dp(on, open == SHEET ? 14 : 6);
        row.setPadding(pad, pad, pad, pad);
        if (open == SHEET) sheet(row);
        else reactions(row);
        tray.addView(row, new LinearLayout.LayoutParams(open == SHEET ? LayoutParams.MATCH_PARENT : LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        tray.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, open == SHEET ? 26 : 34)));
        tray.setVisibility(View.VISIBLE);
    }

    private void sheet(LinearLayout row) {
        String who = Calls.short_(s);
        if (knows(REACTION)) thing(row, R.drawable.i_smile, "React", () -> opens(REACT));
        else why(row, who + "'s app is too old for reactions.");
    }

    private void thing(LinearLayout row, int icon, String says, Runnable tap) {
        LinearLayout c = Look.column(on);
        c.setGravity(Gravity.CENTER_HORIZONTAL);
        ImageView i = new ImageView(on);
        i.setImageDrawable(Look.icon(on, icon, on.getColor(R.color.accent)));
        i.setScaleType(ImageView.ScaleType.CENTER);
        i.setBackground(Look.round(Look.mix(on.getColor(R.color.sheet), on.getColor(R.color.accent), .11f), Look.dp(on, 28)));
        c.addView(i, new LinearLayout.LayoutParams(Look.dp(on, 56), Look.dp(on, 56)));
        TextView t = Look.text(on, says, 14, R.color.ink);
        t.setGravity(Gravity.CENTER);
        Look.add(c, t, 7);
        Look.press(c, Look.round(0, Look.dp(on, 18)), Look.dp(on, 18), () -> {
            Look.tick(c);
            tap.run();
        });
        c.setContentDescription(says);
        c.setAccessibilityDelegate(Look.BUTTON);
        row.addView(c, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
    }

    private void why(LinearLayout row, String words) {
        TextView t = Look.text(on, words, 14, R.color.mid);
        t.setGravity(Gravity.CENTER);
        t.setPadding(Look.dp(on, 6), 0, Look.dp(on, 6), 0);
        row.addView(t, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
    }

    private void reactions(LinearLayout row) {
        for (int i = 0; i < SENT.length; i++) {
            int which = SENT[i];
            String name = NAMES[i];
            ImageView v = new ImageView(on);
            v.setImageResource(SIGNS[i]);
            v.setScaleType(ImageView.ScaleType.CENTER);
            v.setContentDescription("Send " + name);
            v.setAccessibilityDelegate(Look.BUTTON);
            Look.press(v, Look.round(0, Look.dp(on, 28)), Look.dp(on, 28), () -> react(which, name));
            Look.gives(v);
            row.addView(v, new LinearLayout.LayoutParams(Look.dp(on, 64), Look.dp(on, 52)));
        }
    }

    // -- reactions

    private void react(int which, String name) {
        // Three at once are enough, and one more would not be seen on either phone.
        if (calm() || free() != null) Calls.small(REACTION, new byte[] {(byte) which}, sent -> { if (sent) shows(which, "You sent " + name); });
    }

    /** Where nothing shall move, or the phone has too much to do already. */
    private boolean calm() { return !Look.moves() || s.optInt("strain") >= 3; }

    private Sky free() {
        for (Sky k : skies) if (!k.busy()) return k;
        return null;
    }

    /** One has come from the other side. The kind and the length were checked before. */
    void came(byte[] b) {
        for (int i = 0; b.length == 5 && i < SENT.length; i++) {
            if (b[0] != SENT[i]) continue;
            String sentence = Calls.short_(s) + " sent " + NAMES[i];
            if (on.isSmall()) return;
            shows(SENT[i], sentence);
            words.announceForAccessibility(sentence);
        }
    }

    private void shows(int which, String sentence) {
        if (on.isSmall() || !Calls.is("talking")) return;
        if (calm()) {
            words.setText(sentence);
            words.setVisibility(View.VISIBLE);
            words.removeCallbacks(gone);
            words.postDelayed(gone, 2000);
            return;
        }
        Sky k = free();
        if (k == null) return;
        float w = k.getWidth(), h = k.getHeight();
        k.go(which, new RectF(w * .35f, h * .7f, w * .65f, h * .75f));
    }
}
