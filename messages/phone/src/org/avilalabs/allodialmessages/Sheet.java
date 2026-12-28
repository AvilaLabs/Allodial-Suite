package org.avilalabs.allodialmessages;

import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Something small that comes up from below, over the page. */
class Sheet extends FrameLayout {
    final MainActivity on;
    final LinearLayout in;
    private final View shade;
    private boolean closing;

    Sheet(MainActivity on, String title) {
        super(on);
        this.on = on;
        shade = new View(on);
        shade.setBackgroundColor(0x66000000);
        shade.setOnClickListener(v -> close());
        shade.setContentDescription("Close");
        addView(shade);
        in = Look.column(on);
        in.setBackground(Look.round(on.getColor(R.color.main), Look.dp(on, 28)));
        in.setClickable(true);
        int side = Look.dp(on, 22);
        in.setPadding(side, side, side, side);
        LayoutParams p = new LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT,
            android.view.ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        p.setMargins(side / 3, side, side / 3, side / 3);
        addView(in, p);
        if (title != null) {
            TextView t = Look.weight(Look.text(on, title, 20, R.color.ink), 450);
            t.setAccessibilityHeading(true);
            Look.add(in, t, 0);
        }
        on.hideKeys();
        on.open(this);
        if (Look.moves()) {
            shade.setAlpha(0);
            shade.animate().alpha(1).setDuration(Look.SHORT);
            Look.rise(in, 40);
        }
    }

    void line(String words, Runnable tap) {
        TextView t = Look.text(on, words, 17, R.color.ink);
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setMinHeight(Look.dp(on, 50));
        t.setPadding(Look.dp(on, 14), 0, Look.dp(on, 14), 0);
        t.setAccessibilityDelegate(Look.BUTTON);
        Look.press(t, Look.round(0, Look.dp(on, 16)), Look.dp(on, 16), () -> {
            close();
            tap.run();
        });
        Look.add(in, t, 0);
    }

    void close() {
        if (closing) return;
        closing = true;
        on.closed(this);
        on.hideKeys();
        FrameLayout from = on.over();
        if (!Look.moves()) {
            from.removeView(this);
            return;
        }
        shade.animate().alpha(0).setDuration(Look.SHORT);
        in.animate().alpha(0).translationY(Look.dp(on, 40)).setDuration(Look.SHORT).setInterpolator(Look.EASE)
            .withEndAction(() -> from.removeView(this));
    }
}
