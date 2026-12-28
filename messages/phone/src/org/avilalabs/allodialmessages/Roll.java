package org.avilalabs.allodialmessages;

import android.os.Bundle;
import android.view.Choreographer;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;

/**
 * The rows of a conversation. Only those in sight are there, and everything is placed from below, since that is where the new ones
 * come. It gives way at its ends like rubber, and rows that have to move glide to where they belong.
 */
final class Roll extends ViewGroup {
    /** What it was given: the rows, and where each of them is. */
    static final class Rows {
        static final Rows NONE = new Rows(new Unit[0], Map.of());
        final Unit[] all;
        final Map<String, Unit> where;

        Rows(Unit[] all, Map<String, Unit> where) {
            this.all = all;
            this.where = where;
            for (int i = 0; i < all.length; i++) all[i].index = i;
        }
    }

    private static final int NOTHING = 0, UP = 1, TIMES = 2, REPLY = 3, INSIDE = 4;

    private final Talk talk;
    private final Ink ink;
    private Rows rows = Rows.NONE;
    /** In order, those that are there. */
    private final ArrayList<Line> lines = new ArrayList<>();
    private final ArrayDeque<Line> spare = new ArrayDeque<>();
    /** The lowest row in sight, and how far its lower edge is under the line where the conversation ends. */
    private int anchor;
    private float low;
    private int above, under;
    private boolean filling;

    /** How far it is pulled past an end. It is drawn with less than that. */
    private float pull;
    private final Spring over = new Spring(0, .4f, v -> placeAll());
    /** Rows on their way to their place: 1 at the beginning, and 0 when all are there. */
    private final Spring settle = new Spring(0, .002f, v -> placeAll());
    private final Spring glide = new Spring(0, .5f, this::glided);
    private float glidden;
    private final Spring times = new Spring(0, .4f, v -> lines.forEach(l -> l.reveal(v)));

    private int mode;
    private float downX, downY, lastY, lastX;
    private final int slop;
    private VelocityTracker pace;
    private Line held;
    private float fling;
    private long flung;
    private boolean caught;
    private final Choreographer.FrameCallback flies = this::fly;

    Roll(Talk talk, Ink ink) {
        super(talk.on);
        this.talk = talk;
        this.ink = ink;
        setClipChildren(false);
        setClipToPadding(false);
        slop = ViewConfiguration.get(talk.on).getScaledTouchSlop();
        over.like(.42f, 1);
        settle.like(.36f, .86f);
        glide.like(.5f, 1);
        times.like(.3f, 1);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
    }

    // -- places

    private float base() { return getHeight() - under; }

    /** How high the pages's top and foot are. When the keyboard moves, this comes for every frame, and all rows go along. */
    void room(int above, int under) {
        if (this.above == above && this.under == under) return;
        this.above = above;
        this.under = under;
        if (getHeight() > 0) fill(0);
    }

    Rows rows() { return rows; }

    int count() { return rows.all.length; }

    Unit unit(int i) { return rows.all[i]; }

    Line line(String key) {
        for (Line l : lines) for (Note n : l.u.notes) if (n.key.equals(key)) return l;
        return null;
    }

    /** Whether the end is in sight. */
    boolean atEnd() { return rows.all.length == 0 || anchor == rows.all.length - 1 && low < 60 * ink.d; }

    int firstShown() { return lines.isEmpty() ? 0 : lines.get(0).index; }

    /** The row that is read, to find the place again. Null at the end. */
    String place() { return atEnd() || anchor >= rows.all.length ? null : rows.all[anchor].n.id; }

    /** Goes there without moving. */
    void stand(int index) {
        anchor = Math.max(0, Math.min(rows.all.length - 1, index));
        low = 0;
        if (getHeight() > 0) fill(0);
    }

    /**
     * Other rows. What stays glides to its new place, and `fresh` hears of those that came in at the end.
     */
    void set(Rows now, boolean first, java.util.function.Consumer<Line> fresh) {
        boolean end = atEnd() || first;
        String stay = null;
        if (!end) for (int i = lines.size() - 1; i >= 0 && stay == null; i--) {
            Line l = lines.get(i);
            if (l.index <= anchor && now.where.containsKey(l.u.key)) {
                stay = l.u.key;
                low = l.top + l.getHeight() - base();
            }
        }
        Map<String, Float> was = new HashMap<>();
        // The bubble is what stays in its place, whatever was put above it in its row.
        for (Line l : lines) was.put(l.u.key, l.top + l.head() + l.getTranslationY());
        int before = rows.all.length;
        rows = now;
        if (end || stay == null) {
            anchor = now.all.length - 1;
            if (end) low = Math.min(low, 0);
            low = 0;
        } else anchor = now.where.get(stay).index;
        if (getHeight() == 0) {
            requestLayout();
            return;
        }
        // Rows find their number by the key before anything is placed.
        for (int i = lines.size() - 1; i >= 0; i--) {
            Line l = lines.get(i);
            Unit u = now.where.get(l.u.key);
            if (u == null || !u.key.equals(l.u.key)) {
                drop(l, !first);
                continue;
            }
            l.index = u.index;
            if (!u.same(l.u)) bind(l, u.index);
        }
        lines.sort((a, b) -> a.index - b.index);
        fill(0);
        // When a lot comes at once, for example after a while without a connection, it is simply there.
        if (first || end && now.all.length - before > 3) {
            for (Line l : lines) l.from = 0;
            settle.set(0);
            return;
        }
        boolean moved = false;
        for (Line l : lines) {
            Float old = was.get(l.u.key);
            l.from = old == null ? 0 : Look.clamp(old - l.top - l.head() - pulled(), -getHeight(), getHeight());
            moved |= Math.abs(l.from) > .5f;
            if (old == null && before > 0 && l.index >= before - 2) {
                // It comes from below, together with those that make room for it.
                fresh.accept(l);
                l.from = Math.min(l.getHeight(), dp(60));
                moved = true;
            }
        }
        if (moved) {
            settle.set(1);
            settle.go(0);
        } else settle.set(0);
    }

    private int dp(float n) { return Math.round(n * ink.d); }

    private void bind(Line l, int i) {
        filling = true;
        l.index = i;
        l.show(rows.all[i]);
        l.measure(MeasureSpec.makeMeasureSpec(getWidth(), MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
        l.layout(0, l.top, getWidth(), l.top + l.getMeasuredHeight());
        filling = false;
    }

    private Line take(int i, int at) {
        // One that showed the same last time has nothing to do.
        Line l = null;
        for (Line s : spare) if (s.u.key.equals(rows.all[i].key)) l = s;
        if (l == null) for (Line s : spare) if (s.u.n.kind.equals(rows.all[i].n.kind)) {
            l = s;
            break;
        }
        if (l == null && spare.size() > 6) l = spare.peekFirst();
        filling = true;
        if (l == null) l = new Line(talk, ink);
        else spare.remove(l);
        addViewInLayout(l, at, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT), true);
        // Moving a row alone doesn't make this draw the rows that are new.
        invalidate();
        lines.add(at, l);
        l.from = 0;
        l.reveal(times.now());
        l.select(talk.selectShift());
        if (l.u != null && l.u.same(rows.all[i]) && l.getWidth() == getWidth()) {
            l.index = i;
            if (l.isLayoutRequested()) measure(l);
            filling = false;
        } else bind(l, i);
        return l;
    }

    private void measure(Line l) {
        l.measure(MeasureSpec.makeMeasureSpec(getWidth(), MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
        l.layout(0, l.top, getWidth(), l.top + l.getMeasuredHeight());
    }

    private void drop(Line l, boolean seen) {
        lines.remove(l);
        filling = true;
        removeViewInLayout(l);
        invalidate();
        filling = false;
        l.animate().cancel();
        l.setTranslationY(0);
        l.setAlpha(1);
        spare.addLast(l);
        if (spare.size() > 16) spare.removeFirst();
    }

    private void put(Line l, float top) {
        int t = Math.round(top);
        if (l.top != t || l.getTop() != t) {
            l.offsetTopAndBottom(t - l.getTop());
            l.top = t;
        }
    }

    /**
     * Moves everything down by `by` and fills in what is missing. Gives back how much of it wasn't possible, because an end was
     * reached.
     */
    private float fill(float by) {
        int n = rows.all.length, h = getHeight();
        if (n == 0 || h == 0 || getWidth() == 0) {
            for (int i = lines.size() - 1; i >= 0; i--) drop(lines.get(i), false);
            invalidate();
            return by;
        }
        anchor = Math.max(0, Math.min(n - 1, anchor));
        low += by;
        float left = 0;
        // Twice, since an end is only known when it is there.
        for (int round = 0; round < 3; round++) {
            float most = layRows(h);
            Line top = lines.get(0), end = lines.get(lines.size() - 1);
            float gap = end.index == n - 1 ? base() - (end.top + end.getHeight()) : -1;
            float room = top.index == 0 ? top.top - above : -1;
            boolean small = top.index == 0 && end.index == n - 1 && end.top + end.getHeight() - top.top <= base() - above;
            float wrong = small ? base() - (end.top + end.getHeight()) : gap > 0 ? gap : room > 0 ? -room : 0;
            if (!small && gap > 0 && room > 0) wrong = gap;
            if (Math.abs(wrong) < .6f || most < 0) break;
            low += wrong;
            left -= wrong;
        }
        // The lowest one in sight carries the place from here on.
        for (int i = lines.size() - 1; i >= 0; i--) {
            Line l = lines.get(i);
            if (l.top < base() || i == 0) {
                anchor = l.index;
                low = l.top + l.getHeight() - base();
                break;
            }
        }
        placeAll();
        talk.scrolled();
        // What gave way at an end counts only if it was moved by hand.
        return by == 0 || Math.signum(left) != Math.signum(by) ? 0 : Math.abs(left) > Math.abs(by) ? by : left;
    }

    private float layRows(int h) {
        int more = dp(220), n = rows.all.length;
        Map<Integer, Line> have = new HashMap<>();
        for (Line l : lines) have.put(l.index, l);
        HashSet<Line> keep = new HashSet<>();
        float y = base() + low;
        // Upwards from the one that carries the place. That one is always there, also when there is no room for any: while the screen
        // is turned, the keyboard can be higher than the page for a moment.
        for (int i = anchor; i >= 0 && (i == anchor || y > -more); i--) {
            Line l = have.get(i);
            if (l == null) {
                l = take(i, i == anchor ? spot(i) : 0);
                if (i != anchor && lines.get(0) != l) order();
            }
            keep.add(l);
            put(l, y - l.getHeight());
            y -= l.getHeight();
        }
        y = base() + low;
        for (int i = anchor + 1; i < n && y < h + more; i++) {
            Line l = have.get(i);
            if (l == null) l = take(i, lines.size());
            keep.add(l);
            put(l, y);
            y += l.getHeight();
        }
        for (int i = lines.size() - 1; i >= 0; i--) if (!keep.contains(lines.get(i))) drop(lines.get(i), false);
        order();
        return 0;
    }

    private int spot(int index) {
        int i = 0;
        while (i < lines.size() && lines.get(i).index < index) i++;
        return i;
    }

    private void order() {
        for (int i = 1; i < lines.size(); i++) if (lines.get(i - 1).index > lines.get(i).index) {
            lines.sort((a, b) -> a.index - b.index);
            return;
        }
    }

    private float pulled() { return mode == UP ? Look.rubber(pull, getHeight() * .5f) : over.now(); }

    private void placeAll() {
        float p = pulled(), s = settle.now();
        for (Line l : lines) l.setTranslationY(p + l.from * s);
        talk.placed();
    }

    @Override protected void onMeasure(int w, int h) { setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h)); }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        filling = true;
        for (Line x : lines) if (x.isLayoutRequested() || x.getWidth() != getWidth()) {
            if (x.getWidth() != getWidth() && x.getWidth() > 0) x.show(x.u);
            measure(x);
        }
        filling = false;
        if (changed) spare.clear();
        fill(0);
        talk.laid();
    }

    @Override public void requestLayout() { if (!filling) super.requestLayout(); }

    // -- going somewhere

    /** To the newest one. From far away only the last part of the way is shown. */
    void toEnd(boolean moves) {
        if (rows.all.length == 0) return;
        stop();
        int n = rows.all.length - 1;
        float far = dp(900);
        if (!moves || !Look.moves()) {
            anchor = n;
            low = 0;
            fill(0);
            return;
        }
        Line last = null;
        for (Line l : lines) if (l.index == n) last = l;
        if (last == null || last.top + last.getHeight() - base() > far) {
            anchor = n;
            low = Math.min(far, contentAbove(n));
            fill(0);
            last = lines.get(lines.size() - 1);
        }
        glideBy(-(last.top + last.getHeight() - base()));
    }

    private float contentAbove(int n) { return n > 12 ? dp(900) : 0; }

    /** To a message, which stands in the middle then. */
    void toKey(String key, boolean moves) {
        Unit u = rows.where.get(key);
        if (u == null) return;
        int at = u.index;
        stop();
        Line l = line(key);
        float middle = (above + base()) / 2;
        if (l == null) {
            boolean older = at < anchor;
            anchor = at;
            low = 0;
            fill(0);
            l = line(key);
            if (l == null) return;
            float to = middle - (l.top + l.getHeight() / 2f);
            if (!moves || !Look.moves()) {
                fill(to);
                return;
            }
            fill(to - (older ? dp(420) : -dp(420)));
            l = line(key);
            if (l == null) return;
        }
        float to = middle - (l.top + l.getHeight() / 2f);
        if (moves && Look.moves()) glideBy(to);
        else fill(to);
    }

    private void glideBy(float px) {
        glidden = 0;
        glide.set(0);
        glide.go(px, 0, null);
    }

    private void glided(float v) {
        float by = v - glidden;
        glidden = v;
        if (by != 0 && fill(by) != 0) glide.halt();
    }

    /** Those above and below a message that lands hard give way for a moment, the nearest ones the most. */
    void wave(Line from) {
        for (Line l : lines) {
            if (l == from) continue;
            int k = Math.abs(l.index - from.index);
            float by = (l.index < from.index ? -1 : 1) * dp(15) / (1 + k * .55f);
            View b = l.body;
            if (b == null) continue;
            b.animate().translationY(by).setStartDelay(k * 14L).setDuration(70).withEndAction(() ->
                b.animate().translationY(0).setStartDelay(0).setDuration(320)
                    .setInterpolator(new android.view.animation.OvershootInterpolator(2.4f)));
        }
    }

    void select(float v) { for (Line l : lines) l.select(v); }

    void redraw() { lines.forEach(View::invalidate); }

    ArrayList<Line> lines() { return lines; }

    void stop() {
        Choreographer.getInstance().removeFrameCallback(flies);
        fling = 0;
        glide.halt();
    }

    // -- fingers

    @Override public boolean onInterceptTouchEvent(MotionEvent m) {
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                boolean moving = fling != 0 || glide.busy();
                begin(m);
                // One that is flying stops under the finger, and nothing is opened by that.
                if (moving) {
                    caught = true;
                    mode = UP;
                    pull = 0;
                    return true;
                }
            }
            case MotionEvent.ACTION_MOVE -> {
                if (pace != null) pace.addMovement(m);
                return decide(m) && mode != INSIDE;
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> end(m, false);
            default -> { }
        }
        return false;
    }

    private void begin(MotionEvent m) {
        stop();
        caught = false;
        mode = NOTHING;
        downX = lastX = m.getX();
        downY = lastY = m.getY();
        if (pace != null) pace.recycle();
        pace = VelocityTracker.obtain();
        pace.addMovement(m);
        held = null;
        for (Line l : lines) if (m.getY() >= l.getY() && m.getY() < l.getY() + l.getHeight()) held = l;
    }

    /** Which way the finger goes. True once that is clear. */
    private boolean decide(MotionEvent m) {
        if (mode != NOTHING) return true;
        float dx = m.getX() - downX, dy = m.getY() - downY, x = Math.abs(dx), y = Math.abs(dy);
        if (x > slop && x > y * 1.3f && held != null && held.drags(downX, downY - held.getY())) mode = INSIDE;
        else if (y > slop && y >= x * .8f) {
            mode = UP;
            // From where it is now, also if it was still swinging.
            pull = unrubber(over.now());
            over.halt();
        } else if (x > slop && x > y * 1.6f) {
            if (dx < 0) mode = TIMES;
            else if (held != null && held.canSwipe()) mode = REPLY;
            else return false;
        } else return false;
        lastX = m.getX();
        lastY = m.getY();
        downX = lastX;
        downY = lastY;
        return true;
    }

    private float unrubber(float v) {
        float most = getHeight() * .5f, x = Math.min(Math.abs(v), most * .95f);
        return Math.signum(v) * (1 / (1 - x / most) - 1) * most / .55f;
    }

    @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        if (pace == null && m.getActionMasked() != MotionEvent.ACTION_DOWN) return false;
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (!caught) begin(m);
            }
            case MotionEvent.ACTION_MOVE -> {
                pace.addMovement(m);
                if (!decide(m)) return true;
                float dy = m.getY() - lastY;
                lastY = m.getY();
                lastX = m.getX();
                switch (mode) {
                    case UP -> drag(dy - talk.dragged(m.getRawY(), true));
                    case TIMES -> times.set(-Look.clamp(m.getX() - downX, -dp(64), 0) + Math.max(0, Look.rubber(downX - m.getX() - dp(64), dp(24))));
                    case REPLY -> held.swipe(m.getX() - downX);
                    default -> { }
                }
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> end(m, true);
            default -> { }
        }
        return true;
    }

    private void drag(float dy) {
        if (pull != 0) {
            // First back from the end, and only then on.
            float to = pull + dy;
            if (Math.signum(to) == Math.signum(pull) || to == 0) {
                pull = to;
                placeAll();
                return;
            }
            dy = to;
            pull = 0;
        }
        float rest = fill(dy);
        if (rest != 0) {
            pull += rest;
            placeAll();
        }
    }

    private void end(MotionEvent m, boolean mine) {
        if (pace == null) return;
        int was = mode;
        pace.addMovement(m);
        pace.computeCurrentVelocity(1000);
        float v = pace.getYVelocity();
        pace.recycle();
        pace = null;
        talk.let(v);
        if (was == TIMES) times.go(0);
        else if (was == REPLY && held != null) {
            Line l = held;
            if (l.release() && m.getActionMasked() == MotionEvent.ACTION_UP) talk.answer(l.u.n);
        } else if (was == UP) {
            float at = Look.rubber(pull, getHeight() * .5f);
            mode = NOTHING;
            over.set(at);
            if (pull != 0) over.go(0, v * .3f, null);
            else if (Math.abs(v) > 120 && !talk.holds()) {
                fling = Look.clamp(v, -dp(9000), dp(9000));
                flung = 0;
                Choreographer.getInstance().postFrameCallback(flies);
            }
            pull = 0;
        } else if (mine && was == NOTHING && !caught && m.getActionMasked() == MotionEvent.ACTION_UP) talk.on.hideKeys();
        mode = NOTHING;
        held = null;
    }

    private void fly(long now) {
        if (fling == 0) return;
        float t = flung == 0 ? .008f : Math.min(.05f, (now - flung) / 1e9f);
        flung = now;
        // It loses the same share of its speed in each millisecond.
        float slower = (float) Math.exp(-t * 2.05f), by = fling * (1 - slower) / 2.05f;
        fling *= slower;
        float rest = fill(by);
        if (rest != 0) {
            float v = fling;
            fling = 0;
            over.set(0);
            over.go(0, v * .32f, null);
            return;
        }
        if (Math.abs(fling) < 24) {
            fling = 0;
            talk.rested();
            return;
        }
        Choreographer.getInstance().postFrameCallback(flies);
    }

    boolean moving() { return mode == UP || fling != 0 || glide.busy(); }

    @Override public boolean onGenericMotionEvent(MotionEvent m) {
        if (m.getActionMasked() != MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(m);
        stop();
        fill(m.getAxisValue(MotionEvent.AXIS_VSCROLL) * dp(64));
        return true;
    }

    // -- being read aloud

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo i) {
        super.onInitializeAccessibilityNodeInfo(i);
        i.setClassName("android.widget.ListView");
        i.setScrollable(true);
        i.setCollectionInfo(new AccessibilityNodeInfo.CollectionInfo(rows.all.length, 1, false));
        i.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
        if (!atEnd()) i.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
    }

    @Override public boolean performAccessibilityAction(int a, Bundle b) {
        boolean back = a == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
        if (!back && a != AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) return super.performAccessibilityAction(a, b);
        stop();
        float by = (base() - above) * .8f * (back ? 1 : -1), rest = fill(by);
        if (Math.abs(rest) >= Math.abs(by) - 1) return false;
        AccessibilityEvent e = new AccessibilityEvent(AccessibilityEvent.TYPE_VIEW_SCROLLED);
        e.setItemCount(rows.all.length);
        if (!lines.isEmpty()) {
            e.setFromIndex(lines.get(0).index);
            e.setToIndex(anchor);
        }
        sendAccessibilityEventUnchecked(e);
        return true;
    }
}
