package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;

/** A video, as large as the screen. It grows out of its place in the conversation, and a pull up or down sends it back there. */
final class Cinema extends FrameLayout implements Layer {
    private final MainActivity on;
    private final Talk talk;
    private final Note n;
    private final java.util.function.Function<String, Viewer.Place> places;
    private Viewer.Place place;
    private final Film film;
    private final Bitmap first;
    private final LinearLayout top, foot;
    private final ImageView go;
    private final Bar bar;
    private final Spring open = new Spring(0, .0008f, v -> put()), down = new Spring(0, .3f, v -> put()), bars = new Spring(0, .004f, this::barred);
    private final RectF now = new RectF(), whole = new RectF();
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float shape;
    private boolean closing, seen, bare, pulled;
    private float downX, downY;
    private VelocityTracker pace;

    Cinema(MainActivity on, Talk talk, Note n, Bitmap first, java.util.function.Function<String, Viewer.Place> places) {
        super(on);
        this.on = on;
        this.talk = talk;
        this.n = n;
        this.first = first;
        this.places = places;
        shape = n.e.optInt("x", 16) / (float) Math.max(1, n.e.optInt("y", 9));
        place = places.apply(n.id);
        open.like(.36f, .9f);
        down.like(.34f, .84f);
        setWillNotDraw(false);
        film = new Film(on, false);
        film.setAlpha(0);
        film.shown = () -> {
            seen = true;
            film.setAlpha(1);
        };
        film.ended = () -> {
            bare = false;
            bars.go(1);
            looks();
        };
        film.failed = () -> {
            close();
            on.tell("This phone can't play this video. You can save it and open it in another app.");
        };
        addView(film, new LayoutParams(1, 1));
        top = Look.row(on);
        int one = Look.dp(on, 48);
        top.addView(Look.button(on, R.drawable.i_close, -1, "Close", this::close), new LinearLayout.LayoutParams(one, one));
        android.widget.TextView says = Look.weight(Look.text(on, (n.mine ? "You" : talk.name()) + ", " + Talk.full(on, n.at), 15, R.color.main), 500);
        says.setTextColor(-1);
        says.setGravity(Gravity.CENTER);
        top.addView(says, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        top.addView(Look.button(on, R.drawable.i_save, -1, "Save", () -> talk.save(n)), new LinearLayout.LayoutParams(one, one));
        addView(top, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        foot = Look.row(on);
        go = Look.button(on, R.drawable.i_pause, -1, "Pause", this::press);
        foot.addView(go, new LinearLayout.LayoutParams(one, one));
        bar = new Bar();
        foot.addView(bar, new LinearLayout.LayoutParams(0, one, 1));
        foot.addView(Look.button(on, R.drawable.i_forward, -1, "Forward", () -> {
            close();
            talk.forward(java.util.List.of(n));
        }), new LinearLayout.LayoutParams(one, one));
        addView(foot, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        for (View v : new View[] {top, foot}) v.setBackgroundColor(0x66000000);
        Voice.quiet();
        on.open(this, this);
        dark(true);
        if (place != null) place.in().away(place.i());
        setKeepScreenOn(true);
        open.set(0);
        bars.set(0);
        post(() -> {
            open.go(1);
            bars.go(1);
        });
        on.act(() -> Core.run("whole", talk.n, n.id), b -> { if (!closing) film.set(b); });
    }

    private void press() {
        if (!film.plays() && film.at() >= film.length() - 60) film.to(0);
        film.press();
        looks();
    }

    private void looks() {
        boolean is = film.plays();
        go.setImageDrawable(Look.icon(on, is ? R.drawable.i_pause : R.drawable.i_play, -1));
        go.setContentDescription(is ? "Pause" : "Play");
        bar.invalidate();
    }

    private void dark(boolean is) {
        WindowInsetsController c = on.getWindow().getInsetsController();
        int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        if (c != null && Look.light(on)) c.setSystemBarsAppearance(is ? 0 : both, both);
    }

    private void barred(float v) {
        for (View b : new View[] {top, foot}) {
            b.setAlpha(v);
            b.setVisibility(v < .05f ? INVISIBLE : VISIBLE);
        }
    }

    @Override protected void onSizeChanged(int w, int h, int a, int b) { post(this::put); }

    /** Where the film is now. */
    private void put() {
        float w = getWidth(), h = getHeight(), o = open.now(), dy = down.now();
        if (w == 0) return;
        float fw = Math.min(w, h * shape), fh = fw / shape, z = 1 - .35f * Look.clamp(Math.abs(dy) / h, 0, 1);
        whole.set((w - fw * z) / 2, (h - fh * z) / 2 + dy, (w + fw * z) / 2, (h + fh * z) / 2 + dy);
        now.set(whole);
        if (place != null && o != 1) {
            int[] here = new int[2];
            getLocationInWindow(here);
            RectF c = new RectF(place.r());
            c.offset(-here[0], -here[1]);
            // In its place it fills the cell and is cut there.
            float k = Math.max(c.width() / fw, c.height() / fh), x = fw * k / 2, y = fh * k / 2;
            RectF full = new RectF(c.centerX() - x, c.centerY() - y, c.centerX() + x, c.centerY() + y);
            now.set(mix(full.left, whole.left, o), mix(full.top, whole.top, o), mix(full.right, whole.right, o), mix(full.bottom, whole.bottom, o));
        }
        LayoutParams q = (LayoutParams) film.getLayoutParams();
        if (q.width != Math.round(fw) || q.height != Math.round(fh)) {
            q.width = Math.round(fw);
            q.height = Math.round(fh);
            film.setLayoutParams(q);
        }
        film.setPivotX(0);
        film.setPivotY(0);
        film.setScaleX(now.width() / fw);
        film.setScaleY(now.height() / fh);
        film.setTranslationX(now.left);
        film.setTranslationY(now.top);
        if (place == null) film.setAlpha(seen ? Look.clamp(o, 0, 1) : 0);
        invalidate();
    }

    private static float mix(float a, float b, float f) { return a + (b - a) * f; }

    @Override protected void onDraw(Canvas c) {
        float back = Look.clamp(open.now(), 0, 1) * Look.clamp(1 - Math.abs(down.now()) / (Math.max(1, getHeight()) * .55f), .2f, 1);
        c.drawColor(Look.mix(0, 0xff000000, back));
        if (first == null || seen) return;
        p.setAlpha(place == null ? (int) (255 * Look.clamp(open.now(), 0, 1)) : 255);
        c.drawBitmap(first, null, now, p);
    }

    @Override public void fit(Insets b, int keys) {
        top.setPadding(b.left + Look.dp(on, 4), b.top + Look.dp(on, 4), b.right + Look.dp(on, 4), Look.dp(on, 4));
        foot.setPadding(b.left + Look.dp(on, 6), Look.dp(on, 4), b.right + Look.dp(on, 6), b.bottom + Look.dp(on, 4));
    }

    @Override public void back() { close(); }

    @Override public void backAt(float v) { open.set(1 - .22f * v); }

    @Override public void backOff() { open.go(1); }

    private void close() {
        if (closing) return;
        closing = true;
        film.hold(true);
        if (place != null) place.in().away(-1);
        place = places.apply(n.id);
        if (place != null) place.in().away(place.i());
        on.closed(this);
        dark(false);
        bars.go(0);
        Viewer.Place at = place;
        open.like(.32f, 1).go(0, 0, () -> {
            if (at != null) at.in().away(-1);
            film.stop();
            on.over().removeView(this);
        });
    }

    @Override public boolean dispatchTouchEvent(MotionEvent m) { return !closing && super.dispatchTouchEvent(m); }

    @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                downX = m.getX();
                downY = m.getY();
                pulled = false;
                pace = VelocityTracker.obtain();
                pace.addMovement(m);
            }
            case MotionEvent.ACTION_MOVE -> {
                if (pace != null) pace.addMovement(m);
                float dy = m.getY() - downY;
                if (!pulled && Math.abs(dy) > ViewConfiguration.get(on).getScaledTouchSlop() && Math.abs(dy) > Math.abs(m.getX() - downX)) {
                    pulled = true;
                    downY = m.getY();
                    bars.go(0);
                    dy = 0;
                }
                if (pulled) down.set(dy);
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (pace == null) return true;
                pace.computeCurrentVelocity(1000);
                float v = pace.getYVelocity();
                pace.recycle();
                pace = null;
                if (!pulled) {
                    bare = !bare;
                    bars.go(bare ? 0 : 1);
                } else if (Math.abs(down.now()) > getHeight() * .13f || Math.abs(v) > Look.dp(on, 700)) {
                    close();
                    down.like(.32f, 1).go(0, v * .3f, null);
                } else {
                    down.go(0, v, null);
                    if (!bare) bars.go(1);
                }
            }
            default -> { }
        }
        return true;
    }

    /** How far it is. The finger can move it. */
    private final class Bar extends View {
        private final android.text.TextPaint words = Ink.pen(on, 13, -1, 500);
        private float held = -1;

        Bar() {
            super(on);
            words.setFontFeatureSettings("tnum");
            setContentDescription("Place in the video");
        }

        private float room() { return words.measureText("00:00") + Look.dp(on, 10); }

        @Override protected void onDraw(Canvas c) {
            float d = getResources().getDisplayMetrics().density, y = getHeight() / 2f, a = room(), b = getWidth() - room();
            float at = held >= 0 ? held : film.at() / (float) film.length();
            p.setAlpha(255);
            p.setColor(0x55ffffff);
            c.drawRoundRect(a, y - 1.5f * d, b, y + 1.5f * d, 2 * d, 2 * d, p);
            p.setColor(-1);
            c.drawRoundRect(a, y - 1.5f * d, a + (b - a) * at, y + 1.5f * d, 2 * d, 2 * d, p);
            c.drawCircle(a + (b - a) * at, y, (held >= 0 ? 8 : 6) * d, p);
            float h = y + words.getTextSize() * .36f;
            c.drawText(Voice.time((long) (at * film.length())), 4 * d, h, words);
            c.drawText(Voice.time(film.length()), b + 10 * d, h, words);
            if (film.plays()) postInvalidateOnAnimation();
            else if (!seen) postInvalidateDelayed(100);
        }

        @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
            if (m.getActionMasked() == MotionEvent.ACTION_UP || m.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                held = -1;
                film.hold(false);
            } else {
                if (held < 0) film.hold(true);
                held = Look.clamp((m.getX() - room()) / (getWidth() - 2 * room()), 0, 1);
                film.to(held);
            }
            invalidate();
            return true;
        }
    }
}
