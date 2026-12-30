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
    static final int REACTION = 1, DRAWING = 3;
    private static final int CLOSED = 0, SHEET = 1, REACT = 2, DRAW = 3;
    private static final int[] SENT = {Sky.HEART, Sky.BALLOONS, Sky.CONFETTI, Sky.FIREWORKS};
    private static final int[] SIGNS = {R.drawable.i_r_heart, R.drawable.i_r_balloon, R.drawable.i_r_confetti, R.drawable.i_r_firework};
    private static final String[] NAMES = {"a heart", "balloons", "confetti", "fireworks"};
    private static final String[] INKS = {"White", "Yellow", "Red", "Green", "Blue"};

    private final CallPage on;
    /** The lines, and up to three reactions over the pictures. */
    final CallInk ink;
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
        ink = new CallInk(on);
        for (int i = 0; i < skies.length; i++) {
            skies[i] = new Sky(on);
            // The faces stay in view, also with all three at once.
            skies[i].dusk = .3f;
        }
        tray = Look.column(on);
        tray.setGravity(Gravity.CENTER_HORIZONTAL);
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

    boolean drawing() { return open == DRAW; }

    boolean sheet() { return open == SHEET; }

    /** The button beside the others. */
    void tap() { opens(open == CLOSED ? SHEET : CLOSED); }

    void close() { opens(CLOSED); }

    /** The call has ended, or the page or the call isn't there to be looked at anymore. Nothing of it is kept. */
    void end() {
        close();
        ink.clear();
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
        ink.draws(what == DRAW);
        built = "";
        if (what == CLOSED) {
            tray.removeAllViews();
            tray.setVisibility(View.GONE);
        } else build();
        on.funChanged();
    }

    private void build() {
        if (open == DRAW && (!knows(DRAWING) || !on.pictured())) {
            opens(SHEET);
            return;
        }
        String is = open + " " + knows(REACTION) + knows(DRAWING) + knows(CallPhoto.PHOTO) + on.pictured() + (open == DRAW ? ink.color : 0);
        if (is.equals(built)) return;
        built = is;
        tray.removeAllViews();
        LinearLayout row = Look.row(on);
        row.setGravity(Gravity.CENTER);
        int pad = Look.dp(on, open == SHEET ? 14 : 6);
        row.setPadding(pad, pad, pad, pad);
        tray.addView(row, new LinearLayout.LayoutParams(open == SHEET ? LayoutParams.MATCH_PARENT : LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        if (open == SHEET) sheet(row);
        else if (open == REACT) reactions(row);
        else colors(row);
        tray.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, open == SHEET ? 26 : 34)));
        tray.setVisibility(View.VISIBLE);
    }

    private void sheet(LinearLayout row) {
        String who = Calls.short_(s);
        if (knows(REACTION)) thing(row, R.drawable.i_smile, "React", () -> opens(REACT));
        else why(row, who + " needs to update Messages to get reactions.");
        // Over a locked screen the app can't be shown.
        if (!on.getSystemService(android.app.KeyguardManager.class).isKeyguardLocked()) thing(row, R.drawable.i_game, "Play", on::plays);
        if (knows(CallPhoto.PHOTO) && on.pictured()) thing(row, R.drawable.i_camera, "Photo", on::asksPhoto);
        else if (!knows(CallPhoto.PHOTO) && knows(REACTION)) why(row, who + " needs to update Messages to take photos together.");
        if (!knows(DRAWING)) why(row, who + " needs to update Messages to draw.");
        else if (!on.pictured()) why(row, "Turn on your camera to draw.");
        else thing(row, R.drawable.i_edit, "Draw", () -> opens(DRAW));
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

    private void colors(LinearLayout row) {
        // On a narrow screen the last two go below.
        LinearLayout more = on.getResources().getDisplayMetrics().widthPixels < Look.dp(on, 7 * 48 + 28) ? Look.row(on) : row;
        for (int i = 0; i < CallInk.COLORS.length; i++) {
            int color = i;
            View dot = new View(on);
            boolean is = ink.color == i;
            android.graphics.drawable.GradientDrawable d = Look.round(CallInk.COLORS[i], Look.dp(on, 20));
            d.setStroke(Look.dp(on, 1), 0x40808080);
            int in = Look.dp(on, is ? 6 : 10);
            dot.setBackground(new android.graphics.drawable.InsetDrawable(d, in));
            dot.setContentDescription(INKS[i]);
            dot.setSelected(is);
            dot.setAccessibilityDelegate(Look.BUTTON);
            dot.setOnClickListener(v -> {
                Look.tick(v);
                ink.color = color;
                build();
            });
            row.addView(dot, new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        }
        tool(more, R.drawable.i_undo, "Undo", ink::undo);
        tool(more, R.drawable.i_erase, "Clear your drawing", ink::wipe);
        if (more != row) {
            more.setGravity(Gravity.CENTER);
            tray.addView(more, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        }
    }

    private void tool(LinearLayout row, int icon, String says, Runnable tap) {
        ImageView v = Look.button(on, icon, on.getColor(R.color.ink), says, () -> {
            Look.tick(row);
            tap.run();
        });
        row.addView(v, new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 52)));
    }

    // -- reactions

    private void react(int which, String name) {
        // Three at once are enough, and one more would not be seen on either phone.
        if (calm() || free() != null) Calls.small(REACTION, new byte[] {(byte) which}, sent -> { if (sent) shows(which, "You sent " + name); });
    }

    /** A few words over the pictures, for a moment. */
    void tells(String sentence) {
        words.setText(sentence);
        words.setVisibility(View.VISIBLE);
        words.removeCallbacks(gone);
        words.postDelayed(gone, 2000);
        words.announceForAccessibility(sentence);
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
            tells(sentence);
            return;
        }
        Sky k = free();
        if (k == null) return;
        float w = k.getWidth(), h = k.getHeight();
        k.go(which, new RectF(w * .35f, h * .7f, w * .65f, h * .75f));
    }
}
