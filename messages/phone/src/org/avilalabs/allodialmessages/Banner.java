package org.avilalabs.allodialmessages;

import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

/** Says at the top that something came from somebody else. A tap goes there, and a push upwards sends it away. */
final class Banner extends FrameLayout {
    private final MainActivity on;
    private final int n;
    private final Spring down = new Spring(0, .003f, this::moved);
    private final TextView words;
    private TextView title;
    private final Runnable late = this::late;
    private boolean closed, pulled;
    private float from, last;
    private long when;

    Banner(MainActivity on, JSONObject p) {
        super(on);
        this.on = on;
        n = p.optInt("n");
        LinearLayout r = Look.row(on);
        int in = Look.dp(on, 12);
        r.setPadding(in, in, Look.dp(on, 18), in);
        GradientDrawable d = Look.round(on.getColor(R.color.sheet), Look.dp(on, 24));
        d.setStroke(Look.dp(on, 1), on.getColor(R.color.line));
        r.setBackground(d);
        r.setElevation(Look.dp(on, 10));
        Face f = new Face(on);
        f.set(p);
        r.addView(f, new LinearLayout.LayoutParams(Look.dp(on, 42), Look.dp(on, 42)));
        LinearLayout c = Look.column(on);
        TextView a = Look.weight(Look.text(on, Stay.title(p), 15.5f, R.color.ink), 600), b = Look.text(on, "", 15, R.color.mid);
        words = b;
        title = a;
        for (TextView t : new TextView[] {a, b}) {
            t.setSingleLine();
            t.setEllipsize(android.text.TextUtils.TruncateAt.END);
            Look.add(c, t, 0);
        }
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1);
        w.leftMargin = in;
        r.addView(c, w);
        int side = Look.dp(on, 10);
        FrameLayout.LayoutParams q = new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.TOP);
        q.setMargins(side, on.bars().top + Look.dp(on, 6), side, side);
        addView(r, q);
        setClipChildren(false);
        setClipToPadding(false);
        setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        setOnClickListener(v -> {
            close();
            JSONObject now = p.has("invite") ? p : Person.find(on.state(), n);
            if (now != null) People.open(on, now);
        });
        on.over().addView(this, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.TOP));
        down.like(.42f, .78f);
        down.set(0);
        Look.tick(this);
        post(() -> down.go(1));
        say(p);
    }

    /** One more from the same person changes the words and stays a little longer. False if this is about somebody else. */
    boolean say(JSONObject p) {
        if (closed || p.optInt("n") != n) return false;
        String last = p.has("invite") ? p.optString("from") + " invites you to this group" : p.optString("last");
        words.setText(last.replace('\n', ' '));
        title.setText(Stay.title(p));
        setContentDescription(Stay.title(p) + ": " + last);
        removeCallbacks(late);
        postDelayed(late, 4200);
        return true;
    }

    private void late() {
        if (pulled) postDelayed(late, 1000);
        else close();
    }

    private void moved(float v) {
        float h = getHeight() == 0 ? Look.dp(on, 140) : getHeight() + Look.dp(on, 12);
        setTranslationY((v - 1) * h);
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        if (closed) return false;
        float h = Math.max(1, getHeight()), dy = m.getRawY() - from;
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> from = m.getRawY();
            case MotionEvent.ACTION_MOVE -> {
                if (!pulled && Math.abs(dy) < ViewConfiguration.get(on).getScaledTouchSlop()) break;
                pulled = true;
                last = dy / h;
                when = m.getEventTime();
                down.set(1 + (dy < 0 ? last : Look.rubber(dy, h * .4f) / h));
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                boolean was = pulled;
                pulled = false;
                if (!was) break;
                if (last < -.18f && m.getEventTime() - when < 400) close();
                else down.go(1);
                return true;
            }
            default -> { }
        }
        return super.onTouchEvent(m);
    }

    void close() {
        if (closed) return;
        closed = true;
        down.like(.3f, 1).go(0, 0, () -> on.over().removeView(this));
    }
}
