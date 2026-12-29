package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.function.IntConsumer;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows how a message can arrive, with the message that is about to be sent. What is chosen plays again and again. */
final class Effects extends FrameLayout implements Layer {
    static final String[] NAMES = {"Slam", "Loud", "Gentle", "Hidden", "Balloons", "Confetti", "Fireworks", "Lasers", "Heart", "Echo",
        "Spotlight"};
    private static final String[] SAYS = {"It lands and shakes the others", "It comes up large", "It starts out quiet",
        "Dust lies over it until it is rubbed off", "Balloons rise over the conversation", "Confetti falls over the conversation",
        "Fireworks go up over the conversation", "Light sweeps out of it", "A heart grows out of it", "It is there many times",
        "A light falls on it"};

    private final MainActivity on;
    private final String text;
    private final Tray tray;
    private final IntConsumer send;
    private final Runnable after;
    private final LinearLayout all, foot;
    private final FrameLayout stage;
    private final TextView says;
    private final TextView[] pills = new TextView[NAMES.length];
    private final Sky sky;
    private final Line line;
    private int chosen;
    private boolean closing;
    private final Spring up = new Spring(0, .003f, this::at);
    private final Runnable again = this::play;

    Effects(MainActivity on, Talk talk, Ink ink, String text, Tray tray, IntConsumer send, Runnable after) {
        super(on);
        this.on = on;
        boolean later = text.isEmpty() && tray.isEmpty();
        this.tray = tray;
        this.text = later ? "Hello!" : text;
        this.send = send;
        this.after = after;
        setBackgroundColor(ink.main);
        setClickable(true);
        all = Look.column(on);
        LinearLayout top = Look.row(on);
        top.addView(Look.button(on, R.drawable.i_close, ink.ink, "Close", this::close), new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        TextView title = Look.weight(Look.text(on, "Send with an effect", 18, R.color.ink), 450);
        title.setAccessibilityHeading(true);
        title.setPadding(Look.dp(on, 6), 0, 0, 0);
        top.addView(title);
        all.addView(top);
        stage = new FrameLayout(on);
        stage.setClipChildren(false);
        line = new Line(talk, ink);
        line.preview = true;
        stage.addView(line, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        all.addView(stage, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        foot = Look.column(on);
        int side = Look.dp(on, 14);
        foot.setPadding(side, 0, side, side);
        says = Look.text(on, "", 14.5f, R.color.dim);
        says.setGravity(Gravity.CENTER);
        says.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        Look.add(foot, says, 0);
        rows("The message", 0, 4);
        rows("The whole conversation", 4, 8);
        rows(null, 8, 11);
        Look.add(foot, Look.pill(on, Look.FULL, later ? "Use it for my next message" : "Send", () -> {
            int k = chosen + 1;
            close();
            send.accept(k);
        }), 16);
        all.addView(foot);
        addView(all);
        sky = new Sky(on);
        addView(sky);
        up.like(.32f, 1);
        setAlpha(0);
        on.open(this, this);
        up.go(1);
        choose(0);
    }

    private void rows(String title, int from, int to) {
        if (title != null) Look.add(foot, Look.weight(Look.text(on, title, 13, R.color.dim), 500), from == 0 ? 16 : 14);
        LinearLayout r = Look.row(on);
        for (int i = from; i < to; i++) {
            int k = i;
            TextView t = Look.pill(on, Look.SOFT, NAMES[i], () -> choose(k));
            t.setPadding(Look.dp(on, 6), 0, Look.dp(on, 6), 0);
            t.setSingleLine();
            t.setAutoSizeTextTypeUniformWithConfiguration(9, 15, 1, android.util.TypedValue.COMPLEX_UNIT_SP);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, Look.dp(on, 48), 1);
            if (i > from) p.leftMargin = Look.dp(on, 7);
            r.addView(t, p);
            pills[i] = t;
        }
        Look.add(foot, r, 7);
    }

    private void choose(int k) {
        chosen = k;
        for (int i = 0; i < pills.length; i++) {
            boolean is = i == k;
            pills[i].setBackground(Look.round(on.getColor(is ? R.color.accent : R.color.on), Look.dp(on, 24)));
            pills[i].setTextColor(on.getColor(is ? R.color.on_accent : R.color.ink));
            pills[i].setSelected(is);
        }
        says.setText(SAYS[k]);
        sky.stop();
        try {
            java.util.List<JSONObject> l = tray.notes(text);
            if (l.isEmpty()) l = java.util.List.of(new JSONObject().put("kind", "text").put("text", text.isEmpty() ? "Hello!" : text));
            Note[] all = new Note[l.size()];
            for (int i = 0; i < all.length; i++) all[i] = new Note(l.get(i).put("key", "p" + k + "-" + i + "-" + System.nanoTime()).put("mine", true)
                .put("effect", i == all.length - 1 || k + 1 == Sky.HIDDEN ? k + 1 : 0).put("show", true).put("at", System.currentTimeMillis() / 1000));
            line.show(new Unit(all));
        } catch (JSONException e) {
            return;
        }
        removeCallbacks(again);
        postDelayed(again, 260);
    }

    private void play() {
        if (closing || line.body == null) return;
        int e = chosen + 1;
        switch (e) {
            case Sky.SLAM -> line.slam(9);
            case Sky.LOUD -> line.loud();
            case Sky.GENTLE -> line.gentle();
            case Sky.HIDDEN -> line.rubbed();
            default -> sky.go(e, line);
        }
        if (!Look.moves()) return;
        removeCallbacks(again);
        if (e == Sky.HIDDEN) postDelayed(() -> { if (chosen + 1 == Sky.HIDDEN && !closing) choose(chosen); }, 3600);
        else postDelayed(again, e < Sky.HIDDEN ? 2900 : Sky.LONG[e] + 700);
    }

    private void at(float v) {
        setAlpha(Look.clamp(v, 0, 1));
        all.setTranslationY((1 - v) * Look.dp(on, 26));
    }

    @Override public void fit(Insets b, int keys) { all.setPadding(b.left, b.top, b.right, b.bottom); }

    @Override public void back() { close(); }

    @Override public void backAt(float p) { up.set(1 - .3f * p); }

    @Override public void backOff() { up.go(1); }

    @Override public boolean dispatchTouchEvent(MotionEvent m) { return !closing && super.dispatchTouchEvent(m); }

    private void close() {
        if (closing) return;
        closing = true;
        sky.stop();
        removeCallbacks(again);
        on.closed(this);
        after.run();
        up.like(.24f, 1).go(0, 0, () -> on.over().removeView(this));
    }
}
