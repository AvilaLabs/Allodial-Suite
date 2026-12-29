package org.avilalabs.allodialmessages;

import android.graphics.Insets;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Something small that comes up from below, over the page. It can be pulled down again by hand. */
class Sheet extends FrameLayout implements Layer {
    final MainActivity on;
    final LinearLayout in;
    private final ScrollView box;
    private final View shade;
    /** 0 when it is open, and 1 when it is out of sight. */
    private final Spring up = new Spring(1, .001f, this::moved);
    private boolean closing, pulled;
    private int keys;
    private float downX, downY;
    private VelocityTracker pace;

    Sheet(MainActivity on, String title) {
        super(on);
        this.on = on;
        shade = new View(on);
        shade.setBackgroundColor(0x66000000);
        shade.setOnClickListener(v -> close());
        shade.setContentDescription("Close");
        addView(shade);
        in = Look.column(on);
        in.setClickable(true);
        int side = Look.dp(on, 22);
        in.setPadding(side, side, side, side);
        in.setClipToPadding(false);
        box = Look.scroll(in);
        box.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, 30)));
        box.setClipToOutline(true);
        addView(box, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        View grip = new View(on);
        grip.setBackground(Look.round(on.getColor(R.color.line), Look.dp(on, 2)));
        LinearLayout.LayoutParams g = new LinearLayout.LayoutParams(Look.dp(on, 36), Look.dp(on, 4));
        g.gravity = Gravity.CENTER_HORIZONTAL;
        g.topMargin = -Look.dp(on, 12);
        g.bottomMargin = Look.dp(on, title == null ? 8 : 16);
        in.addView(grip, g);
        if (title != null) {
            TextView t = Look.weight(Look.text(on, title, 21, R.color.ink), 560);
            t.setAccessibilityHeading(true);
            Look.add(in, t, 0);
        }
        on.hideKeys();
        up.like(.36f, .84f);
        on.open(this, this);
        up.set(1);
        // Its height is known after the first layout.
        post(() -> { if (!closing) up.go(0); });
    }

    private void moved(float v) {
        int h = box.getHeight() == 0 ? getResources().getDisplayMetrics().heightPixels : box.getHeight() + Look.dp(on, 40);
        box.setTranslationY(v * h - keys);
        shade.setAlpha(Look.clamp(1 - v, 0, 1));
    }

    @Override public void fit(Insets bars, int all) {
        keys = Math.max(0, all - bars.bottom);
        int side = Look.dp(on, 8);
        LayoutParams p = (LayoutParams) box.getLayoutParams();
        int top = bars.top + side + keys;
        if (p.topMargin != top || p.bottomMargin != bars.bottom + side || p.leftMargin != bars.left + side) {
            p.setMargins(bars.left + side, top, bars.right + side, bars.bottom + side);
            box.setLayoutParams(p);
        }
        moved(up.now());
    }

    @Override public void back() { close(); }

    @Override public void backAt(float p) { up.set(.14f * p); }

    @Override public void backOff() { up.go(0); }

    @Override public boolean onInterceptTouchEvent(MotionEvent m) {
        if (m.getActionMasked() == MotionEvent.ACTION_DOWN) {
            downX = m.getRawX();
            downY = m.getRawY();
            pulled = false;
            if (pace != null) pace.recycle();
            pace = VelocityTracker.obtain();
        }
        if (pace != null) pace.addMovement(m);
        float dy = m.getRawY() - downY;
        if (m.getActionMasked() != MotionEvent.ACTION_MOVE || dy < Look.dp(on, 12) || dy < Math.abs(m.getRawX() - downX) * 1.5f
            || box.canScrollVertically(-1)) return false;
        downY = m.getRawY();
        return pulled = true;
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        if (!pulled || pace == null) return super.onTouchEvent(m);
        pace.addMovement(m);
        float h = Math.max(1, box.getHeight()), dy = m.getRawY() - downY;
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_MOVE -> up.set(dy > 0 ? dy / h : Look.rubber(dy, h * .1f) / h);
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                pace.computeCurrentVelocity(1000);
                float v = pace.getYVelocity() / h;
                pace.recycle();
                pace = null;
                pulled = false;
                if (v > 1.2f || dy > h * .4f && v > -.5f) close(v);
                else up.go(0, v, null);
            }
            default -> { }
        }
        return true;
    }

    TextView line(String words, Runnable tap) {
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
        // Its words stand under the heading, and what lights up when it is pressed is a little wider.
        LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) t.getLayoutParams();
        p.leftMargin = p.rightMargin = -Look.dp(on, 14);
        t.setLayoutParams(p);
        return t;
    }

    /** A line with a drawing in front. */
    TextView line(int icon, String words, Runnable tap) {
        TextView t = line(words, tap);
        t.setCompoundDrawablesRelativeWithIntrinsicBounds(Look.icon(on, icon, on.getColor(R.color.mid)), null, null, null);
        t.setCompoundDrawablePadding(Look.dp(on, 14));
        return t;
    }

    /** One of several, with a check at the one that counts now. */
    TextView choice(String words, boolean is, Runnable tap) {
        TextView t = line(words, tap);
        if (is) t.setCompoundDrawablesRelativeWithIntrinsicBounds(null, null, Look.icon(on, R.drawable.i_check, on.getColor(R.color.accent)), null);
        t.setSelected(is);
        return t;
    }

    void close() { close(0); }

    /** It goes away. */
    void ended() { }

    private void close(float speed) {
        if (closing) return;
        closing = true;
        ended();
        on.hideKeys();
        on.closed(this);
        // Whoever taps on goes to the page, although this is still on its way down.
        shade.setClickable(false);
        up.like(.3f, 1).go(1, Math.max(speed, 0), () -> on.over().removeView(this));
    }

    @Override public boolean dispatchTouchEvent(MotionEvent m) { return !closing && super.dispatchTouchEvent(m); }
}
