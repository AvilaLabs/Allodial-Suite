package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeProvider;

/**
 * The keys, what is offered over them, and everything that a finger can do there. It is one view that draws all of it, so that a key is seen in
 * the first frame after the touch. Nothing is made anew while somebody types that the memory would have to be cleared of later.
 *
 * A letter counts when the finger comes down. All else counts when it leaves, or when the next finger comes down, whichever is first.
 */
final class Keys extends View {
    /** What the rest of the keyboard does when it is asked to. */
    interface Around {
        void emoji();

        void settings();

        void hand(int side);

        /** To the keyboard of the phone, where that is another one. */
        void phones();

        boolean another();
    }

    /** For the page where given sentences are typed: where the finger was, in keys. */
    interface Heard {
        void letter(char drawn, float x, float y, long t);

        void other(int code, long t);
    }

    Heard heard;

    static final int LETTER = 1, WAIT = 2, HOLD = 3, GLIDE = 4, SPACE = 5, CURSOR = 6, DELETE = 7, SHIFT = 8, STRIP = 9, DONE = 10;
    private static final int MOST = 10, WAY = 1600;
    /** Millimeters would be better, but phones lie about them. In keys: so far a finger goes before it means the way and not the letter. */
    private static final float GLIDES = .85f;

    static final class Finger {
        int id = -1, is;
        Plan.Key key;
        float x, y, downX, downY, letX;
        long at;
        /** `went`: the cursor has moved with it. */
        boolean moved, went;
    }

    final Typist typist;
    private final Around around;
    private final Handler later = new Handler(Looper.getMainLooper());
    final Finger[] fingers = new Finger[MOST];
    private boolean stale = true;
    Plan plan;
    private int made = -1;
    Tone tone;
    private Skin skin;
    private int tint;
    Drawable delete, smile, lock, gear, board, left, right, wide, go, send, find, done, next;

    /** The corner of the first letter, and the size of a key. */
    float x0, y0, w, h, dp;
    int strip;
    private int bottom;

    // The row that a long press opens
    Plan.Key held;
    int heldAt;
    float heldLeft, heldTop, heldW;

    // The way of a finger over the letters: across, down and time, and the same in pixels for the trail
    final float[] way = new float[WAY * 3];
    int ways;
    private float length;
    private long wayFrom, looked, rest = 80;
    long wayEnd;
    boolean large, glided;

    private int many;
    private long shiftAt;
    private boolean shiftUsed;
    private final AudioManager audio;
    private final AccessibilityManager access;
    Typeface face;
    /** The time a touch came in, for the page that measures. */
    static long touched;

    Keys(Context c, Typist typist, Around around) {
        super(c);
        this.typist = typist;
        this.around = around;
        for (int i = 0; i < MOST; i++) fingers[i] = new Finger();
        audio = c.getSystemService(AudioManager.class);
        access = c.getSystemService(AccessibilityManager.class);
        setSoundEffectsEnabled(false);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        look();
        typist.face = this::changed;
    }

    private void look() {
        Context c = getContext();
        dp = getResources().getDisplayMetrics().density;
        tint = Set.tint(c);
        tone = Tone.of(c);
        int ink = tone.ink, onAccent = tone.onAccent;
        face = getResources().getFont(R.font.inter);
        delete = icon(R.drawable.k_delete, tone.mid);
        smile = icon(R.drawable.i_smile, tone.mid);
        lock = icon(R.drawable.i_lock, tone.dim);
        gear = icon(R.drawable.k_gear, ink);
        board = icon(R.drawable.k_keys, ink);
        left = icon(R.drawable.k_left, ink);
        right = icon(R.drawable.k_right, ink);
        wide = icon(R.drawable.k_wide, ink);
        go = icon(R.drawable.k_enter, onAccent);
        send = icon(R.drawable.i_send, onAccent);
        find = icon(R.drawable.i_search, onAccent);
        done = icon(R.drawable.i_check, onAccent);
        next = icon(R.drawable.i_next, onAccent);
        skin = new Skin(this);
        stale = true;
        made = -1;
    }

    private Drawable icon(int id, int color) { return Look.icon(getContext(), id, color); }

    @Override protected void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        look();
        requestLayout();
        invalidate();
    }

    // -- where everything is

    boolean flat() { return getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE; }

    int bottom() { return bottom; }

    /** How high the navigation bar is. */
    void bottom(int px) {
        if (px == bottom) return;
        bottom = px;
        requestLayout();
    }

    /** After a setting or the field has changed. */
    void fresh() { skin.fresh(); }

    void renew() {
        if (tint != Set.tint(getContext())) look();
        made = -1;
        requestLayout();
        changed();
    }

    private boolean digits() { return Set.digits(getContext()) || typist.password; }

    private float row() { return dp * (flat() ? 41 : 54) * Set.height(getContext()) / 100; }

    @Override protected void onMeasure(int width, int height) {
        int full = MeasureSpec.getSize(width);
        int rows = digits() ? 5 : 4;
        strip = Math.round(dp * (flat() ? 38 : 44));
        setMeasuredDimension(full, Math.round(strip + rows * row() + dp * 4) + bottom);
    }

    @Override protected void onSizeChanged(int nw, int nh, int ow, int oh) {
        made = -1;
        invalidate();
    }

    private int planned() {
        return typist.page * 100 + (digits() ? 50 : 0) + typist.kind * 10 + Set.hand(getContext()) + Set.money(getContext()) * 1000;
    }

    private void plan() {
        int is = planned();
        if (is == made && plan != null || getWidth() == 0) return;
        made = is;
        stale = true;
        plan = new Plan(typist.page, digits(), typist.kind, around.another(), Set.money(getContext()));
        int hand = flat() ? 0 : Set.hand(getContext());
        // A hand's width at most, on tablets and on phones that lie on their side
        float all = getWidth(), use = Math.min(all, flat() ? 700 * dp : 600 * dp);
        if (hand != 0) use = Math.min(use, all * .84f);
        x0 = hand == 1 ? 0 : hand == 2 ? all - use : (all - use) / 2;
        w = use / 10;
        float room = getHeight() - bottom - dp * 4 - strip;
        // The page of signs has as many rows as the letters have, so that nothing jumps.
        h = room / (digits() ? 5 : 4);
        y0 = strip + (digits() && plan.digits ? h : 0);
        if (digits() && !plan.digits) {
            h = room / 4;
            y0 = strip;
        }
        for (Plan.Key k : plan.keys) {
            k.left = x0 + k.x * w;
            k.top = y0 + k.y * h;
            k.right = k.left + k.w * w;
            k.bottom = k.top + h;
        }
        if (typist.page == Plan.LETTERS) {
            float[] at = new float[55];
            for (Plan.Key k : plan.keys) {
                if (k.letter()) {
                    at[(k.code - 'a') * 2] = k.x + k.w / 2;
                    at[(k.code - 'a') * 2 + 1] = k.y + .5f;
                } else if (k.code == ' ') {
                    at[52] = k.x;
                    at[53] = k.x + k.w;
                    at[54] = k.y;
                }
            }
            typist.core.keys(at);
        }
        setSystemGestureExclusionRects(java.util.List.of(new android.graphics.Rect(0, strip, getWidth(), getHeight() - bottom)));
    }

    /** The key at a place. There is no gap between them, and a letter reaches as far as the edge if nothing else is there. */
    private Plan.Key at(float x, float y) {
        plan();
        if (plan == null) return null;
        // Thumbs come down low: a little of the space bar belongs to the letters over it.
        int row = (int) Math.floor((y - y0 - (y - y0 > 2.5f * h ? h * .06f : 0)) / h);
        row = Math.max(plan.digits ? -1 : 0, Math.min(3, row));
        float at = (x - x0) / w;
        Plan.Key best = null;
        float far = Float.MAX_VALUE;
        for (int i = 0; i < plan.keys.size(); i++) {
            Plan.Key k = plan.keys.get(i);
            if ((int) k.y != row) continue;
            float d = at < k.x ? k.x - at : Math.max(0, at - k.x - k.w);
            if (d < far) {
                far = d;
                best = k;
            }
        }
        return best;
    }

    private void changed() {
        if (planned() != made) plan();
        stale = true;
        invalidate();
        if (access.isEnabled() && access.isTouchExplorationEnabled()) sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED);
    }

    // -- fingers

    private Finger finger(int id) {
        for (Finger f : fingers) if (f.id == id) return f;
        return null;
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        int i = e.getActionIndex();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                // Each movement comes at once, and not all of them together with the next frame.
                requestUnbufferedDispatch(e);
                for (Finger f : fingers) f.id = -1;
                down(e, i);
            }
            case MotionEvent.ACTION_POINTER_DOWN -> down(e, i);
            case MotionEvent.ACTION_MOVE -> {
                for (int p = 0; p < e.getPointerCount(); p++) {
                    Finger f = finger(e.getPointerId(p));
                    if (f == null) continue;
                    for (int t = 0; t < e.getHistorySize(); t++) move(f, e.getHistoricalX(p, t), e.getHistoricalY(p, t), e.getHistoricalEventTime(t));
                    move(f, e.getX(p), e.getY(p), e.getEventTime());
                }
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
                Finger f = finger(e.getPointerId(i));
                if (f != null) {
                    f.x = e.getX(i);
                    f.y = e.getY(i);
                    up(f, e.getEventTime());
                    f.id = -1;
                }
            }
            case MotionEvent.ACTION_CANCEL -> {
                for (Finger f : fingers) {
                    if (f.id >= 0 && f.is == GLIDE) ways = 0;
                    f.id = -1;
                }
                held = null;
                skin.none();
                later.removeCallbacksAndMessages(null);
                invalidate();
            }
            default -> { }
        }
        return true;
    }

    private void down(MotionEvent e, int i) {
        typist.same();
        // The next finger settles what the ones before it have begun.
        for (Finger f : fingers) {
            if (f.id < 0) continue;
            if (f.is == WAIT || f.is == SPACE || f.is == CURSOR || f.is == HOLD || f.is == GLIDE) up(f, e.getEventTime());
            if (f.is == LETTER || f.is == DELETE) skin.up(f.key);
            if (f.is == LETTER) f.is = DONE;
            if (f.is == DELETE) f.is = DONE;
            if (f.is == SHIFT) shiftUsed = true;
        }
        later.removeCallbacksAndMessages(null);
        Finger f = finger(-1);
        if (f == null) return;
        f.id = e.getPointerId(i);
        f.x = f.downX = f.letX = e.getX(i);
        f.y = f.downY = e.getY(i);
        f.at = e.getEventTime();
        f.moved = f.went = false;
        touched = Latency.on ? Latency.time(e) : 0;
        // A thumb that is a little too high while somebody types means the letter below, and not a word up there.
        float reach = f.at - lettered < 350 ? .34f : .16f;
        if (f.y < strip - reach * h) {
            f.key = null;
            f.is = STRIP;
            invalidate();
            return;
        }
        if (side(f.x, f.y)) {
            f.is = DONE;
            return;
        }
        Plan.Key k = f.key = at(f.x, f.y);
        if (k == null) {
            f.is = DONE;
            return;
        }
        buzz(k);
        if (heard != null && !k.letter()) heard.other(k.code, f.at);
        if (!k.letter()) skin.down(k, false);
        lettered = k.letter() ? f.at : 0;
        if (k.letter()) {
            f.is = LETTER;
            for (Finger o : fingers) if (o.id >= 0 && o.is == SHIFT && typist.shift == Typist.SMALL) typist.shift = Typist.ONCE;
            // What the other app draws comes later anyway, so this view is drawn first.
            boolean first = typist.shift != Typist.SMALL;
            skin.down(k, first);
            invalidate();
            char c = typist.letter((char) k.code, (f.x - x0) / w, (f.y - y0) / h);
            if (heard != null) heard.letter((char) k.code, (f.x - x0) / w, (f.y - y0) / h, f.at);
            large = first;
            if (Character.toLowerCase(c) != k.code) go(f, key(Character.toLowerCase(c), k));
            ways = 0;
            glided = false;
            length = 0;
            wayFrom = f.at;
            put(f.x, f.y, f.at);
            hold(f);
        } else if (k.code == ' ') {
            f.is = SPACE;
            hold(f);
        } else if (k.code == Plan.DELETE) {
            f.is = DELETE;
            many = 0;
            typist.back(0);
            later.postDelayed(() -> again(f), 380);
        } else if (k.code == Plan.SHIFT) {
            f.is = SHIFT;
            shiftUsed = false;
            boolean twice = f.at - shiftAt < 320;
            shiftAt = f.at;
            typist.shift(twice || typist.shift == Typist.SMALL ? twice ? Typist.LOCKED : Typist.ONCE : Typist.SMALL);
        } else if (k.code == Plan.TO_SIGNS || k.code == Plan.TO_LETTERS || k.code == Plan.TO_MORE || k.code == Plan.TO_DIGITS) {
            // It turns at once, and a finger that goes on to a sign writes that one and comes back.
            f.is = WAIT;
            back0 = typist.page;
            typist.turn(k.code == Plan.TO_SIGNS ? Plan.SIGNS : k.code == Plan.TO_MORE ? Plan.MORE : k.code == Plan.TO_DIGITS ? Plan.DIGITS
                : Plan.LETTERS);
        } else {
            f.is = WAIT;
            hold(f);
        }
        invalidate();
    }

    private int back0;

    /** The finger is on another key now. */
    private void go(Finger f, Plan.Key k) {
        if (k != f.key) {
            skin.up(f.key);
            skin.down(k, large);
        }
        f.key = k;
    }

    private long lettered;

    private Plan.Key key(int code, Plan.Key or) {
        for (int i = 0; i < plan.keys.size(); i++) if (plan.keys.get(i).code == code) return plan.keys.get(i);
        return or;
    }

    private void hold(Finger f) {
        int id = f.id;
        if (f.key.code != ' ' && f.key.more.length == 0) return;
        later.postDelayed(() -> {
            if (f.id != id || f.moved) return;
            if (f.is == SPACE) {
                f.is = CURSOR;
                f.letX = f.x;
                buzz(null);
                stale = true;
            } else if (f.is == LETTER || f.is == WAIT) {
                if (f.is == LETTER && f.key != at(f.downX, f.downY)) return;
                open(f);
            }
            invalidate();
        }, Set.hold(getContext()));
    }

    private void open(Finger f) {
        held = f.key;
        skin.open();
        f.is = HOLD;
        int n = held.more.length;
        heldW = Math.min(Math.max(w, 38 * dp), (getWidth() - 12 * dp) / n);
        // The first one is right over the key, and the others go to where there is room.
        float mid = (held.left + held.right) / 2;
        boolean toLeft = mid > getWidth() / 2f && n > 1;
        heldLeft = toLeft ? mid + heldW / 2 - heldW * n : mid - heldW / 2;
        heldLeft = Math.max(4 * dp, Math.min(heldLeft, getWidth() - 4 * dp - heldW * n));
        heldTop = Math.max(2 * dp, held.top - h * 1.02f);
        heldAt = 0;
        heldRight = toLeft;
        buzz(null);
        pick(f);
    }

    private boolean heldRight;

    int slot(int i) { return heldRight ? held.more.length - 1 - i : i; }

    private void pick(Finger f) {
        int i = (int) Math.floor((f.x - heldLeft) / heldW);
        int was = heldAt;
        // As long as it hasn't left the key, it is the first one.
        heldAt = !f.moved ? 0 : slot(Math.max(0, Math.min(held.more.length - 1, i)));
        if (heldAt != was) tick();
        invalidate();
    }

    private void again(Finger f) {
        if (f.id < 0 || f.is != DELETE) return;
        many++;
        boolean more = typist.back(many);
        if (more && many % 2 == 1) tick();
        if (more) later.postDelayed(() -> again(f), many > 18 ? 170 : many > 6 ? 38 : 60);
    }

    private void put(float x, float y, long t) {
        if (ways >= WAY) return;
        float a = (x - x0) / w, b = (y - y0) / h;
        if (ways > 0) length += (float) Math.hypot(a - way[ways * 3 - 3], (b - way[ways * 3 - 2]) * h / w);
        way[ways * 3] = a;
        way[ways * 3 + 1] = b;
        way[ways * 3 + 2] = t - wayFrom;
        ways++;
    }

    private void move(Finger f, float x, float y, long t) {
        if (x == f.x && y == f.y) return;
        f.x = x;
        f.y = y;
        float dx = x - f.downX, dy = y - f.downY;
        switch (f.is) {
            case LETTER -> {
                put(x, y, t);
                float d = (float) Math.hypot(dx, dy) / w;
                if (d > .3f) f.moved = true;
                if (!typist.glides()) {
                    // Without gliding, a finger that slides over to the neighbor means that one.
                    Plan.Key k = at(x, y);
                    if (d > .5f && k != f.key && k != null && k.letter() && t - f.at > 90) {
                        typist.instead(String.valueOf((char) (large ? Character.toUpperCase(k.code) : k.code)));
                        go(f, k);
                        f.downX = x;
                        f.downY = y;
                        tick();
                        invalidate();
                    }
                } else if (d > GLIDES && t - f.at > 45) {
                    f.is = GLIDE;
                    looked = t;
                    later.removeCallbacksAndMessages(null);
                    typist.takeBack();
                    go(f, null);
                    glided = true;
                    stale = true;
                    invalidate();
                }
            }
            case GLIDE -> {
                put(x, y, t);
                if (length > 1.6f && t - looked > rest) {
                    long from = SystemClock.elapsedRealtimeNanos();
                    typist.preview(way, ways, h / w, large);
                    // The slower the phone, the more seldom, so that the line keeps up with the finger.
                    rest = Math.max(80, (SystemClock.elapsedRealtimeNanos() - from) / 100_000);
                    looked = t;
                    stale = true;
                }
                invalidate();
            }
            case HOLD -> {
                if (Math.hypot(dx, dy) > .35f * w) f.moved = true;
                pick(f);
            }
            case SPACE -> {
                // A thumb in a hurry slips on it, and still means a space.
                if (Math.abs(dx) > 14 * dp && t - f.at > 120) {
                    f.is = CURSOR;
                    f.moved = true;
                    f.letX = x;
                    stale = true;
                    invalidate();
                }
            }
            case CURSOR -> {
                float step = 9 * dp;
                int n = (int) ((x - f.letX) / step);
                if (n != 0) {
                    f.letX += n * step;
                    f.went = true;
                    typist.go(n);
                    tick();
                }
            }
            case SHIFT -> {
                // From shift to a letter in one go
                Plan.Key k = Math.hypot(dx, dy) < .6f * w ? null : at(x, y);
                if (k != null && k != f.key && (k.letter() || k.code == Plan.SHIFT)) {
                    if (k.letter()) typist.shift(Typist.ONCE);
                    large = true;
                    go(f, k);
                    invalidate();
                }
            }
            case WAIT -> {
                if (Math.hypot(dx, dy) < .3f * w) return;
                f.moved = true;
                Plan.Key k = at(x, y);
                if (k != f.key && k != null) {
                    boolean turned = f.key.code <= Plan.TO_SIGNS;
                    if (k.plain || !turned) {
                        go(f, k);
                        invalidate();
                    }
                }
            }
            default -> { }
        }
    }

    private void up(Finger f, long t) {
        later.removeCallbacksAndMessages(null);
        Plan.Key k = f.key;
        skin.up(k);
        // On a busy phone, the wait for a long press can end before a finger that left in time is heard of.
        if (t - f.at < Set.hold(getContext()) && (f.is == HOLD && !f.moved || f.is == CURSOR && !f.went)) {
            f.is = f.is == CURSOR ? SPACE : held.letter() ? LETTER : WAIT;
            held = null;
            back0 = typist.page;
        }
        switch (f.is) {
            case LETTER -> { }
            case WAIT -> {
                boolean turned = f.moved && typist.page != back0 && k.plain;
                if (k.plain) typist.sign(k.label);
                else act(k.code);
                if (turned) typist.turn(back0);
                back0 = typist.page;
            }
            case HOLD -> {
                int c = held.more[heldAt];
                boolean letter = held.letter();
                held = null;
                if (c < 0) {
                    act(c);
                } else {
                    String s = new String(Character.toChars(c));
                    if (letter) typist.instead(large ? s.toUpperCase(java.util.Locale.ROOT) : s);
                    else typist.sign(s);
                }
            }
            case GLIDE -> {
                put(f.x, f.y, t);
                wayEnd = SystemClock.uptimeMillis();
                stale = true;
                // A thumb in a hurry slips a little on its key. That is a letter and not a way.
                Plan.Key one = length < 1.25f && t - f.at < 150 ? at(f.downX, f.downY) : null;
                if (one != null && one.letter()) {
                    ways = 0;
                    if (large && typist.shift == Typist.SMALL) typist.shift = Typist.ONCE;
                    typist.letter((char) one.code, (f.downX - x0) / w, (f.downY - y0) / h);
                } else {
                    typist.glide(way, ways, h / w, large);
                }
            }
            case SPACE -> typist.space(t);
            case CURSOR -> {
                typist.stay();
                stale = true;
            }
            case SHIFT -> {
                if (k.letter()) {
                    typist.letter((char) k.code, (f.x - x0) / w, (f.y - y0) / h);
                    typist.shift(Typist.SMALL);
                }
                // Held while others came down, it was only for them.
                if (shiftUsed) typist.shift(Typist.SMALL);
            }
            case STRIP -> {
                int i = place(f.x);
                if (f.y < strip * 1.4f && i >= 0 && i == place(f.downX)) {
                    buzz(null);
                    if (typist.offer[i] != null) typist.pick(i);
                }
            }
            default -> { }
        }
        f.is = DONE;
        invalidate();
    }

    private void act(int code) {
        switch (code) {
            case Plan.ENTER -> typist.enter();
            case Plan.TO_EMOJI -> around.emoji();
            case Plan.SETTINGS -> around.settings();
            case Plan.PHONES -> around.phones();
            case Plan.HAND -> around.hand(Set.hand(getContext()) == 0 ? 2 : 0);
            default -> { }
        }
    }

    private int place(float x) {
        float part = (getWidth() - 2 * edge()) / 3;
        return x < edge() || x > getWidth() - edge() ? -1 : Math.min(2, (int) ((x - edge()) / part));
    }

    float edge() { return 6 * dp; }

    // -- what is felt and heard

    private void buzz(Plan.Key k) {
        Buzz.press(this);
        if (Set.sound(getContext())) {
            int s = k == null ? AudioManager.FX_KEYPRESS_STANDARD : k.code == ' ' ? AudioManager.FX_KEYPRESS_SPACEBAR
                : k.code == Plan.DELETE ? AudioManager.FX_KEYPRESS_DELETE : k.code == Plan.ENTER ? AudioManager.FX_KEYPRESS_RETURN
                : AudioManager.FX_KEYPRESS_STANDARD;
            audio.playSoundEffect(s);
        }
    }

    private void tick() { Buzz.tick(this); }

    // -- drawing

    @Override protected void onDraw(Canvas c) {
        plan();
        if (plan == null) return;
        Latency.drawing(touched);
        touched = 0;
        skin.draw(c, stale);
        stale = false;
        for (Finger f : fingers) {
            if (f.id < 0 || f.is != STRIP) continue;
            int i = place(f.x);
            if (i >= 0 && typist.offer[i] != null) skin.offer(c, i);
        }
    }

    boolean preview(Plan.Key k) { return Set.preview(getContext()) && !flat() && plan.page != Plan.DIGITS && k.w < 1.6f; }

    /** Where the emoji come from. */
    int[] smile() {
        if (plan != null) for (Plan.Key k : plan.keys) if (k.code == Plan.TO_EMOJI) return new int[] {(int) (k.left + k.right) / 2, (int) (k.top + k.bottom) / 2};
        return new int[] {getWidth() / 2, getHeight() - bottom};
    }

    /** What stands beside the keys if they are drawn for one hand. */
    void beside(Canvas c) {
        int hand = flat() ? 0 : Set.hand(getContext());
        if (hand != 0) {
            float at = hand == 1 ? getWidth() - (getWidth() - 10 * w) / 2 : (getWidth() - 10 * w) / 2;
            draw(c, wide, at, y0 + h, 24 * dp);
            draw(c, hand == 1 ? right : left, at, y0 + 2.4f * h, 24 * dp);
        }
    }

    private static final String[] UP = "A B C D E F G H I J K L M N O P Q R S T U V W X Y Z".split(" ");

    static String up(Plan.Key k) { return UP[k.code - 'a']; }

    Drawable enter() {
        int o = typist.info().imeOptions;
        if ((o & android.view.inputmethod.EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0) return go;
        return switch (o & android.view.inputmethod.EditorInfo.IME_MASK_ACTION) {
            case android.view.inputmethod.EditorInfo.IME_ACTION_SEND, android.view.inputmethod.EditorInfo.IME_ACTION_GO -> send;
            case android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH -> find;
            case android.view.inputmethod.EditorInfo.IME_ACTION_DONE -> done;
            case android.view.inputmethod.EditorInfo.IME_ACTION_NEXT -> next;
            default -> go;
        };
    }

    static void draw(Canvas c, Drawable d, float x, float y, float s) {
        d.setBounds(Math.round(x - s / 2), Math.round(y - s / 2), Math.round(x + s / 2), Math.round(y + s / 2));
        d.draw(c);
    }

    private static final android.util.SparseArray<String> SIGNS = new android.util.SparseArray<>();

    static String sign(int code) {
        String s = SIGNS.get(code);
        if (s == null) SIGNS.put(code, s = new String(Character.toChars(code)));
        return s;
    }

    // -- for whoever can't see it: a finger looks for a key, hears it, and writes it by leaving

    @Override public boolean dispatchHoverEvent(MotionEvent e) {
        if (!access.isTouchExplorationEnabled()) return super.dispatchHoverEvent(e);
        int is = e.getY() < strip ? -2 - place(e.getX()) : index(at(e.getX(), e.getY()));
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_HOVER_ENTER, MotionEvent.ACTION_HOVER_MOVE -> {
                if (is == hovered) return true;
                if (hovered != NOTHING) say(hovered, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
                hovered = is;
                say(is, AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
            }
            case MotionEvent.ACTION_HOVER_EXIT -> {
                hovered = NOTHING;
                say(is, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
                // Over the edge, nothing was meant.
                if (e.getX() > 1 && e.getX() < getWidth() - 1 && e.getY() > 1 && e.getY() < getHeight() - 1) use(is, false);
            }
            default -> { }
        }
        return true;
    }

    private static final int NOTHING = -100;
    private int hovered = NOTHING;

    private int index(Plan.Key k) { return k == null ? NOTHING : plan.keys.indexOf(k); }

    /** Places in the strip are -2 to -4 for the view, and 1000 and more for the system. */
    private static int number(int is) { return is < 0 ? 998 - is : is; }

    private void say(int is, int type) {
        if (is == NOTHING || is == -1) return;
        AccessibilityEvent e = new AccessibilityEvent(type);
        e.setPackageName(getContext().getPackageName());
        e.setClassName("android.inputmethodservice.Keyboard$Key");
        e.setSource(this, number(is));
        e.getText().add(name(is));
        getParent().requestSendAccessibilityEvent(this, e);
    }

    private String name(int is) {
        if (is < 0) return typist.offer[-2 - is] == null ? "" : typist.offer[-2 - is];
        Plan.Key k = plan.keys.get(is);
        return switch (k.code) {
            case Plan.SHIFT -> typist.shift == Typist.LOCKED ? "Capital letters are on" : typist.shift == Typist.ONCE ? "Shift is on" : "Shift";
            case Plan.DELETE -> "Delete";
            case Plan.ENTER -> "Enter";
            case Plan.TO_SIGNS, Plan.TO_MORE -> "Signs";
            case Plan.TO_DIGITS -> "Numbers";
            case Plan.TO_LETTERS -> "Letters";
            case Plan.TO_EMOJI -> "Emoji";
            case ' ' -> "Space";
            case '.' -> "Period";
            case ',' -> "Comma";
            case '₿' -> "Bitcoin symbol";
            case Plan.SATS -> "Sats symbol";
            default -> k.letter() && typist.shift != Typist.SMALL ? "Capital " + up(k) : k.label;
        };
    }

    private void use(int is, boolean held) {
        if (is == NOTHING || is == -1) return;
        typist.same();
        if (is < 0) {
            typist.pick(-2 - is);
            return;
        }
        Plan.Key k = plan.keys.get(is);
        if (held && k.more.length > 0) {
            if (k.more[0] > 0) typist.sign(sign(k.more[0]));
            else act(k.more[0]);
        } else if (k.letter()) {
            typist.letter((char) k.code, k.x + k.w / 2, k.y + .5f);
        } else if (k.plain) {
            typist.sign(k.label);
        } else {
            switch (k.code) {
                case ' ' -> typist.space(SystemClock.uptimeMillis());
                case Plan.DELETE -> typist.back(0);
                case Plan.SHIFT -> typist.shift((typist.shift + 1) % 3);
                case Plan.TO_SIGNS -> typist.turn(Plan.SIGNS);
                case Plan.TO_MORE -> typist.turn(Plan.MORE);
                case Plan.TO_DIGITS -> typist.turn(Plan.DIGITS);
                case Plan.TO_LETTERS -> typist.turn(Plan.LETTERS);
                default -> act(k.code);
            }
        }
        buzz(k);
    }

    private AccessibilityNodeProvider nodes;

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() {
        if (nodes == null) nodes = new Nodes();
        return nodes;
    }

    private final class Nodes extends AccessibilityNodeProvider {
        @Override public AccessibilityNodeInfo createAccessibilityNodeInfo(int id) {
            plan();
            if (plan == null) return null;
            if (id == HOST_VIEW_ID) {
                AccessibilityNodeInfo n = new AccessibilityNodeInfo(Keys.this);
                onInitializeAccessibilityNodeInfo(n);
                n.setContentDescription("Keyboard");
                for (int i = 0; i < 3; i++) if (typist.offer[i] != null) n.addChild(Keys.this, 1000 + i);
                for (int i = 0; i < plan.keys.size(); i++) n.addChild(Keys.this, i);
                return n;
            }
            int is = id >= 1000 ? 998 - id : id;
            if (is >= plan.keys.size() || is < -4) return null;
            AccessibilityNodeInfo n = new AccessibilityNodeInfo(Keys.this, id);
            n.setPackageName(getContext().getPackageName());
            n.setClassName("android.inputmethodservice.Keyboard$Key");
            n.setParent(Keys.this);
            n.setContentDescription(name(is));
            n.setEnabled(true);
            n.setVisibleToUser(true);
            n.setImportantForAccessibility(true);
            n.setTextEntryKey(is >= 0 && plan.keys.get(is).plain);
            android.graphics.Rect r = new android.graphics.Rect();
            if (is < 0) {
                float part = (getWidth() - 2 * edge()) / 3;
                r.set((int) (edge() + (-2 - is) * part), 0, (int) (edge() + (-1 - is) * part), strip);
            } else {
                Plan.Key k = plan.keys.get(is);
                r.set((int) k.left, (int) k.top, (int) k.right, (int) k.bottom);
                if (k.more.length > 0) n.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_LONG_CLICK);
            }
            int[] at = new int[2];
            getLocationOnScreen(at);
            r.offset(at[0], at[1]);
            n.setBoundsInScreen(r);
            n.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK);
            n.addAction(focused == id ? AccessibilityNodeInfo.AccessibilityAction.ACTION_CLEAR_ACCESSIBILITY_FOCUS
                : AccessibilityNodeInfo.AccessibilityAction.ACTION_ACCESSIBILITY_FOCUS);
            n.setAccessibilityFocused(focused == id);
            return n;
        }

        private int focused = HOST_VIEW_ID;

        @Override public boolean performAction(int id, int action, Bundle more) {
            if (id == HOST_VIEW_ID) return performAccessibilityAction(action, more);
            int is = id >= 1000 ? 998 - id : id;
            switch (action) {
                case AccessibilityNodeInfo.ACTION_CLICK -> use(is, false);
                case AccessibilityNodeInfo.ACTION_LONG_CLICK -> use(is, true);
                case AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS -> {
                    focused = id;
                    say(is, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
                }
                case AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS -> {
                    focused = HOST_VIEW_ID;
                    say(is, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
                }
                default -> {
                    return false;
                }
            }
            return true;
        }
    }

    /** How wide a key is, how high, and how many pixels an inch has, for whoever wants to know what a number means. */
    String size() {
        return Math.round(w) + " " + Math.round(h) + " " + Math.round(getResources().getDisplayMetrics().xdpi);
    }

    /** The narrow side beside the keys, when they are drawn for one hand. */
    private boolean side(float x, float y) {
        int hand = flat() ? 0 : Set.hand(getContext());
        if (hand == 0 || y < strip || x > x0 && x < x0 + 10 * w) return false;
        around.hand(y < y0 + 1.7f * h ? 0 : 3 - hand);
        return true;
    }
}
