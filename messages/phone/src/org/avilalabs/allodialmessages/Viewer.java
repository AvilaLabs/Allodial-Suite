package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Bundle;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsetsController;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.function.Function;

/** Pictures, as large as the screen. They grow out of their place in the conversation and go back there. */
final class Viewer extends FrameLayout implements Layer {
    /** Where a picture is in the conversation. */
    record Place(Rect r, Photos in, int i, Bitmap b) { }

    private static final int NOTHING = 0, SIDE = 1, DOWN = 2, MOVE = 3, PINCH = 4;

    private final MainActivity on;
    private final Talk talk;
    private final ArrayList<Note> all;
    private final Function<String, Place> places;
    private final Bitmap[] got;
    private final Stage stage;
    private final LinearLayout top, foot;
    private final TextView says;
    private int at;
    private Place place;
    private boolean closing, bare;

    /** 0 in the conversation, and 1 here. */
    private final Spring open = new Spring(0, .0008f, v -> look());
    private final Spring side = new Spring(0, .3f, v -> look());
    private final Spring zoom = new Spring(1, .001f, v -> zoomed()), panX = new Spring(0, .3f, v -> look()), panY = new Spring(0, .3f, v -> look());
    private final Spring down = new Spring(0, .3f, v -> look()), aside = new Spring(0, .3f, v -> { });
    private final Spring bars = new Spring(0, .004f, this::barred);
    private float pinX, pinY, holdX, holdY;

    Viewer(MainActivity on, Talk talk, ArrayList<Note> all, int at, Function<String, Place> places) {
        super(on);
        this.on = on;
        this.talk = talk;
        this.all = all;
        this.at = Math.max(0, at);
        this.places = places;
        got = new Bitmap[all.size()];
        open.like(.36f, .88f);
        side.like(.34f, 1);
        down.like(.34f, .84f);
        for (Spring s : new Spring[] {zoom, panX, panY}) s.like(.32f, 1);
        stage = new Stage();
        addView(stage);
        top = Look.row(on);
        top.addView(Look.button(on, R.drawable.i_close, -1, "Close", this::close), new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        says = Look.weight(Look.text(on, "", 15, R.color.main), 500);
        says.setTextColor(-1);
        says.setGravity(Gravity.CENTER);
        top.addView(says, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1));
        top.addView(new View(on), new LinearLayout.LayoutParams(Look.dp(on, 48), 1));
        addView(top, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        foot = Look.row(on);
        foot.addView(Look.button(on, R.drawable.i_forward, -1, "Forward", () -> {
            Note n = now();
            close();
            talk.forward(java.util.List.of(n));
        }), new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        foot.addView(new View(on), new LinearLayout.LayoutParams(0, 1, 1));
        foot.addView(Look.button(on, R.drawable.i_save, -1, "Save", () -> talk.save(now())), new LinearLayout.LayoutParams(Look.dp(on, 48), Look.dp(on, 48)));
        addView(foot, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        for (LinearLayout l : new LinearLayout[] {top, foot}) l.setBackgroundColor(0x66000000);
        place = places.apply(now().id);
        if (place != null) got[this.at] = place.b;
        load();
        on.open(this, this);
        dark(true);
        if (place != null) place.in.away(place.i);
        bars.set(0);
        open.set(0);
        post(() -> {
            open.go(1);
            bars.go(1);
        });
        told();
    }

    private void dark(boolean is) {
        WindowInsetsController c = on.getWindow().getInsetsController();
        int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
        if (c != null && Look.light(on)) c.setSystemBarsAppearance(is ? 0 : both, both);
    }

    private Note now() { return all.get(at); }

    private void told() {
        String who = now().mine ? "You" : talk.name();
        says.setText(who + ", " + Talk.full(on, now().at));
        stage.setContentDescription("Picture " + (at + 1) + " of " + all.size() + ", from " + (now().mine ? "you" : who) + ", " + Talk.full(on, now().at));
    }

    /** This one and its neighbours. The others are let go. */
    private void load() {
        for (int i = 0; i < got.length; i++) {
            if (Math.abs(i - at) > 1) {
                got[i] = null;
                continue;
            }
            int k = i;
            if (got[i] != null && Math.max(got[i].getWidth(), got[i].getHeight()) > 1000) continue;
            Pictures.load(on, talk.n, all.get(i).id, true, Pictures.LARGEST, b -> {
                if (Math.abs(k - at) > 1 || got[k] != null && got[k].getWidth() > b.getWidth()) return;
                got[k] = b;
                stage.invalidate();
            });
        }
    }

    private void look() { stage.invalidate(); }

    private void zoomed() {
        // The point under the finger stays where it is.
        panX.set(holdX - pinX * zoom.now());
        panY.set(holdY - pinY * zoom.now());
    }

    private void barred(float v) {
        top.setAlpha(v);
        foot.setAlpha(v);
        int see = v < .05f ? INVISIBLE : VISIBLE;
        top.setVisibility(see);
        foot.setVisibility(see);
    }

    @Override public void fit(Insets b, int keys) {
        top.setPadding(b.left + Look.dp(on, 4), b.top + Look.dp(on, 4), b.right + Look.dp(on, 4), Look.dp(on, 4));
        foot.setPadding(b.left + Look.dp(on, 8), Look.dp(on, 4), b.right + Look.dp(on, 8), b.bottom + Look.dp(on, 4));
    }

    @Override public void back() { close(); }

    @Override public void backAt(float p) { open.set(1 - .22f * p); }

    @Override public void backOff() { open.go(1); }

    private void close() {
        if (closing) return;
        closing = true;
        if (place != null) place.in.away(-1);
        place = places.apply(now().id);
        if (place != null) place.in.away(place.i);
        on.closed(this);
        dark(false);
        bars.go(0);
        Place p = place;
        open.like(.32f, 1).go(0, 0, () -> {
            if (p != null) p.in.away(-1);
            on.over().removeView(this);
        });
    }

    @Override public boolean dispatchTouchEvent(MotionEvent m) { return !closing && super.dispatchTouchEvent(m); }

    /** The picture itself, and what the fingers do with it. */
    private final class Stage extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final Matrix m = new Matrix();
        private final RectF whole = new RectF(), r = new RectF(), clip = new RectF();
        private final ScaleGestureDetector pinch;
        private final GestureDetector taps;
        private final int slop = ViewConfiguration.get(on).getScaledTouchSlop();
        private VelocityTracker pace;
        private int mode;
        private float lastX, lastY, startX, startY;

        Stage() {
            super(on);
            pinch = new ScaleGestureDetector(on, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
                @Override public boolean onScaleBegin(ScaleGestureDetector d) {
                    mode = PINCH;
                    down.go(0);
                    aside.set(0);
                    return true;
                }

                @Override public boolean onScale(ScaleGestureDetector d) {
                    float old = zoom.now(), z = Look.clamp(old * d.getScaleFactor(), .6f, 8);
                    hold(d.getFocusX(), d.getFocusY());
                    zoom.set(z);
                    return true;
                }
            });
            pinch.setQuickScaleEnabled(false);
            taps = new GestureDetector(on, new GestureDetector.SimpleOnGestureListener() {
                @Override public boolean onDoubleTap(MotionEvent e) {
                    boolean in = zoom.now() < 1.2f;
                    if (in) hold(e.getX(), e.getY());
                    else home();
                    if (in) zoom.go(2.6f, 0, Stage.this::settle);
                    return true;
                }

                @Override public boolean onSingleTapConfirmed(MotionEvent e) {
                    bare = !bare;
                    bars.go(bare ? 0 : 1);
                    return true;
                }
            });
        }

        /** What is under this point now keeps its place while the size changes. */
        private void hold(float x, float y) {
            holdX = x - getWidth() / 2f;
            holdY = y - getHeight() / 2f;
            pinX = (holdX - panX.now()) / zoom.now();
            pinY = (holdY - panY.now()) / zoom.now();
        }

        private void home() {
            // Back to the middle: the point that has to stay is the one that is there in the end.
            float z = zoom.now();
            if (Math.abs(z - 1) < .001f) {
                panX.go(0);
                panY.go(0);
                return;
            }
            pinX = panX.now() / (1 - z);
            pinY = panY.now() / (1 - z);
            holdX = pinX;
            holdY = pinY;
            zoom.go(1);
        }

        private void fitted(Bitmap b, RectF to) {
            float f = Math.min(getWidth() / (float) b.getWidth(), getHeight() / (float) b.getHeight()), w = b.getWidth() * f, h = b.getHeight() * f;
            to.set((getWidth() - w) / 2, (getHeight() - h) / 2, (getWidth() + w) / 2, (getHeight() + h) / 2);
        }

        /** How far it may be moved to the sides before an edge comes in. */
        private float roomX() {
            Bitmap b = got[at];
            if (b == null) return 0;
            fitted(b, whole);
            return Math.max(0, (whole.width() * zoom.now() - getWidth()) / 2);
        }

        private float roomY() {
            Bitmap b = got[at];
            if (b == null) return 0;
            fitted(b, whole);
            return Math.max(0, (whole.height() * zoom.now() - getHeight()) / 2);
        }

        @Override protected void onDraw(Canvas c) {
            float o = open.now(), dy = down.now(), h = Math.max(1, getHeight());
            float back = Look.clamp(o, 0, 1) * Look.clamp(1 - Math.abs(dy) / (h * .55f), .2f, 1);
            c.drawColor(Look.mix(0, 0xff000000, back));
            float gap = Look.dp(on, 18), page = getWidth() + gap;
            for (int i = Math.max(0, at - 1); i <= Math.min(got.length - 1, at + 1); i++) {
                Bitmap b = got[i];
                if (b == null) continue;
                float x = (i - at) * page + side.now();
                if (Math.abs(x) >= page) continue;
                fitted(b, whole);
                if (i != at) {
                    if (o < 1) continue;
                    whole.offset(x, 0);
                    c.drawBitmap(b, null, whole, p);
                    continue;
                }
                float z = zoom.now() * (1 - .35f * Look.clamp(Math.abs(dy) / h, 0, 1));
                m.setRectToRect(new RectF(0, 0, b.getWidth(), b.getHeight()), whole, Matrix.ScaleToFit.FILL);
                m.postScale(z, z, getWidth() / 2f, getHeight() / 2f);
                m.postTranslate(panX.now() + x + aside.now(), panY.now() + dy);
                r.set(0, 0, b.getWidth(), b.getHeight());
                m.mapRect(r);
                if (o < 1 || o > 1) {
                    if (place == null) {
                        p.setAlpha((int) (255 * Look.clamp(o, 0, 1)));
                        float s = .86f + .14f * o;
                        r.inset(r.width() * (1 - s) / 2, r.height() * (1 - s) / 2);
                        c.drawBitmap(b, null, r, p);
                        p.setAlpha(255);
                        continue;
                    }
                    // In its place it fills a cell and is cut there. The cut goes away on the way.
                    int[] here = new int[2];
                    getLocationInWindow(here);
                    RectF cell = new RectF(place.r);
                    cell.offset(-here[0], -here[1]);
                    float f = Math.max(cell.width() / b.getWidth(), cell.height() / b.getHeight()), w = b.getWidth() * f / 2, k = b.getHeight() * f / 2;
                    RectF full = new RectF(cell.centerX() - w, cell.centerY() - k, cell.centerX() + w, cell.centerY() + k);
                    clip.set(mix(cell.left, r.left, o), mix(cell.top, r.top, o), mix(cell.right, r.right, o), mix(cell.bottom, r.bottom, o));
                    r.set(mix(full.left, r.left, o), mix(full.top, r.top, o), mix(full.right, r.right, o), mix(full.bottom, r.bottom, o));
                    float round = Look.dp(on, 17) * Look.clamp(1 - o, 0, 1);
                    android.graphics.Path q = new android.graphics.Path();
                    q.addRoundRect(clip, round, round, android.graphics.Path.Direction.CW);
                    c.save();
                    c.clipPath(q);
                    c.drawBitmap(b, null, r, p);
                    c.restore();
                } else c.drawBitmap(b, m, p);
            }
        }

        private float mix(float a, float b, float f) { return a + (b - a) * f; }

        @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent e) {
            pinch.onTouchEvent(e);
            taps.onTouchEvent(e);
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN -> {
                    mode = NOTHING;
                    startX = lastX = e.getX();
                    startY = lastY = e.getY();
                    pace = VelocityTracker.obtain();
                    pace.addMovement(e);
                    panX.halt();
                    panY.halt();
                    // One that is still on its way to the side is caught.
                    if (side.busy()) {
                        side.halt();
                        mode = SIDE;
                    }
                }
                case MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_POINTER_UP -> {
                    int left = e.getActionMasked() == MotionEvent.ACTION_POINTER_UP && e.getActionIndex() == 0 ? 1 : 0;
                    lastX = e.getX(left);
                    lastY = e.getY(left);
                    mode = PINCH;
                }
                case MotionEvent.ACTION_MOVE -> {
                    if (pace != null) pace.addMovement(e);
                    drag(e);
                }
                case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> let();
                default -> { }
            }
            return true;
        }

        private void drag(MotionEvent e) {
            float x = e.getX(), y = e.getY(), dx = x - lastX, dy = y - lastY;
            if (mode == NOTHING) {
                float ax = Math.abs(x - startX), ay = Math.abs(y - startY);
                if (Math.max(ax, ay) < slop) return;
                mode = zoom.now() > 1.02f ? MOVE : ax > ay ? SIDE : DOWN;
                lastX = x;
                lastY = y;
                return;
            }
            lastX = x;
            lastY = y;
            switch (mode) {
                case MOVE, PINCH -> {
                    if (e.getPointerCount() > 1 || zoom.now() < 1.02f) return;
                    float rx = roomX(), ry = roomY(), nx = panX.now() + dx;
                    // Past the edge, the next picture comes.
                    if (Math.abs(nx) > rx && Math.signum(dx) == Math.signum(nx)) {
                        side.set(side.now() + dx * .6f);
                        nx = Math.signum(nx) * rx;
                    } else if (side.now() != 0) {
                        float s = side.now() + dx;
                        side.set(Math.signum(s) == Math.signum(side.now()) ? s : 0);
                        nx = panX.now();
                    }
                    panX.set(nx);
                    float ny = panY.now() + dy;
                    panY.set(Math.abs(ny) > ry && Math.signum(dy) == Math.signum(ny) ? panY.now() + dy * .35f : ny);
                }
                case SIDE -> {
                    boolean end = at == 0 && side.now() + dx > 0 || at == got.length - 1 && side.now() + dx < 0;
                    side.set(side.now() + (end ? dx * .35f : dx));
                }
                case DOWN -> {
                    down.set(down.now() + dy);
                    aside.set(aside.now() + dx * .8f);
                    bars.go(0);
                }
                default -> { }
            }
        }

        private void let() {
            float vx = 0, vy = 0;
            if (pace != null) {
                pace.computeCurrentVelocity(1000);
                vx = pace.getXVelocity();
                vy = pace.getYVelocity();
                pace.recycle();
                pace = null;
            }
            if (mode == DOWN) {
                if (Math.abs(down.now()) > getHeight() * .13f || Math.abs(vy) > Look.dp(on, 700)) {
                    // From where it is now into its place.
                    close();
                    down.like(.32f, 1).go(0, vy * .3f, null);
                    aside.go(0);
                } else {
                    down.go(0, vy, null);
                    aside.go(0);
                    if (!bare) bars.go(1);
                }
                return;
            }
            float s = side.now();
            if (s != 0) {
                int way = Math.abs(vx) > Look.dp(on, 350) ? vx < 0 ? 1 : -1 : Math.abs(s) > getWidth() * .4f ? s < 0 ? 1 : -1 : 0;
                if (way > 0 && s > 0 || way < 0 && s < 0 || at + way < 0 || at + way >= got.length) way = 0;
                if (way != 0) turn(way);
                side.go(0, vx, null);
            }
            if (mode == MOVE || mode == PINCH) {
                if (s == 0 && mode == MOVE) {
                    panX.go(Look.clamp(panX.now() + vx * .22f, -roomX(), roomX()), vx, null);
                    panY.go(Look.clamp(panY.now() + vy * .22f, -roomY(), roomY()), vy, null);
                } else settle();
            }
        }

        private void settle() {
            float z = zoom.now();
            if (z < 1.05f) {
                home();
                return;
            }
            if (z > 4) {
                zoom.go(4, 0, this::settle);
                return;
            }
            panX.go(Look.clamp(panX.now(), -roomX(), roomX()));
            panY.go(Look.clamp(panY.now(), -roomY(), roomY()));
        }

        private void turn(int way) {
            at += way;
            side.set(side.now() + way * (getWidth() + Look.dp(on, 18)));
            zoom.halt();
            pinX = pinY = holdX = holdY = 0;
            zoom.set(1);
            if (place != null) place.in.away(-1);
            place = places.apply(now().id);
            if (place != null) place.in.away(place.i);
            load();
            told();
        }

        @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo i) {
            super.onInitializeAccessibilityNodeInfo(i);
            i.setScrollable(got.length > 1);
            if (at + 1 < got.length) i.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
            if (at > 0) i.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
        }

        @Override public boolean performAccessibilityAction(int a, Bundle b) {
            int way = a == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD ? 1 : a == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD ? -1 : 0;
            if (way == 0) return super.performAccessibilityAction(a, b);
            if (at + way < 0 || at + way >= got.length) return false;
            turn(way);
            side.set(0);
            return true;
        }
    }
}
