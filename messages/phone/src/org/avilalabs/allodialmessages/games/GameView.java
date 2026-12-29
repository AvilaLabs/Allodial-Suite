package org.avilalabs.allodialmessages;

import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.HapticFeedbackConstants;
import android.view.View;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * A board that draws itself. The same one is used in the conversation, in the list of games and on the whole screen. Only there it
 * is `live` and can be touched.
 */
abstract class GameView extends View {
    final MainActivity on;
    final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    final boolean dark;
    /** One dp. */
    final float d;
    boolean live;
    /** The game as it is told, and what is to be drawn. */
    JSONObject e = new JSONObject(), v = new JSONObject();
    /** Where a move goes, as hex. */
    Consumer<String> out = m -> { };
    /** The other one's name, on the whole screen. */
    String who = "";
    /** Told when the buttons under the board have to change. */
    Runnable changed = () -> { };
    Tones tones;
    private Runnable done;
    private long last;

    GameView(MainActivity on) {
        super(on);
        this.on = on;
        p.setTypeface(on.getResources().getFont(R.font.inter));
        d = on.getResources().getDisplayMetrics().density;
        dark = (on.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    // -- what each game says

    /** How high it is for a width of 1, on the whole screen and in a card. */
    abstract float high();

    float cardHigh() { return high(); }

    /** What stays free beside it on the whole screen. */
    float margin() { return 14 * d; }

    /** True if it wants all the room there is, and lays everything out in it by itself. The buttons then lie over its lower end. */
    boolean whole() { return false; }

    /** What has to be said about the last move, if the rules have nothing to say. */
    String note() { return ""; }

    /** A picture of it is made for both, so it calls us by our name. Null when that is done. */
    void picture(String me) { }

    /** True while nothing but the game is to be seen, not even the words and buttons under it. */
    boolean alone() { return false; }

    /** Whether it can be drawn with what was made for another size, until that is made anew. */
    boolean scales() { return false; }

    /** How high those are. */
    int foot;

    /** True if it lies on its side in a card. */
    boolean lies() { return false; }

    /** The part of it that is also in the card. */
    RectF core() { return new RectF(0, getHeight() - getWidth() * cardHigh(), getWidth(), getHeight()); }

    /** The same, known before anything is worked out. */
    RectF shape() { return core(); }

    private String taken = "";

    /** The game stands like this now. */
    abstract void rest();

    /** Shows a move. `ended` is called when it is over. */
    abstract void go(Step s);

    /** Moves whatever moves. True if it isn't at its end yet. */
    abstract boolean tick(float dt);

    abstract void paint(Canvas c);

    /** The size is known. */
    void fit(float w, float h) { }

    /** Buttons that belong to this game right now. */
    void tools(Consumer<View> row) { }

    /** For somebody who can't see it. */
    abstract String say();

    /** What a move that was just made looks like. It comes before the move is written down. */
    void fly(Step.Track t) { }

    /** Whether this move was already shown while the finger did it. */
    boolean shown(Step s) { return false; }

    /** A move that wasn't allowed or couldn't be written down. */
    void refused() { rest(); }

    // -- from outside

    final void take(JSONObject e, JSONObject view) {
        this.e = e;
        first = e.optBoolean("first");
        v = view == null ? new JSONObject() : view;
        done = null;
        // News about something else must not take a piece out of a hand.
        String now = e.optString("id") + e.optInt("steps") + e.optBoolean("turn") + e.optString("end") + v;
        if (now.equals(taken)) return;
        taken = now;
        rest();
        setContentDescription(Games.name(e.optInt("game")) + ". " + say());
        wake();
    }

    final void step(Step s, Runnable done) {
        taken = "";
        this.done = done;
        first = s.first;
        if (s.move.length == 0 || !Look.moves() || shown(s)) {
            ended();
            return;
        }
        go(s);
        wake();
    }

    /** What moves is over. */
    final void ended() {
        Runnable r = done;
        done = null;
        if (r != null) post(r);
    }

    /** Whether we began. A step says that too, as it is often shown before the game itself is told. */
    private boolean first;

    final boolean mine() { return first; }

    final boolean turn() { return live && e.optBoolean("turn"); }

    final void wake() {
        last = 0;
        postInvalidateOnAnimation();
    }

    final void sound(int what, float loud, float pitch) {
        if (tones != null) tones.play(what, loud, pitch);
    }

    final void feel(boolean strong) {
        if (live && GamePage.feels(on)) performHapticFeedback(strong ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CLOCK_TICK);
    }

    /** Said to somebody who listens. */
    final void announce(String s) { if (live && Nodes.reader(on)) announceForAccessibility(s); }

    final int color(int id) { return on.getColor(id); }

    // -- the clock

    /** Wood, cloth and pieces take a while to work out, so that happens beside everything else. */
    static final ExecutorService MAKERS = Executors.newFixedThreadPool(3, r -> {
        Thread t = new Thread(r, "boards");
        t.setDaemon(true);
        t.setPriority(Thread.NORM_PRIORITY - 1);
        return t;
    });
    private volatile int asked;
    private boolean ready;
    private float shown;
    /** What is seen until then: the picture of the card. */
    private Bitmap cover;

    /** Whether the picture of the card looks right in the place of the board. */
    boolean covers() { return true; }

    /** Takes the look of a smaller one until this one is ready. */
    final void coverWith(GameView small) {
        if (!small.ready || small.getWidth() == 0 || !covers()) return;
        cover = Bitmap.createBitmap(small.getWidth(), small.getHeight(), Bitmap.Config.ARGB_8888);
        small.paint(new Canvas(cover));
    }

    @Override protected final void onSizeChanged(int w, int h, int a, int b) {
        if (w <= 0 || h <= 0) return;
        ready &= scales();
        int n = ++asked;
        MAKERS.execute(() -> {
            synchronized (this) {
                if (n != asked) return;
                fit(w, h);
            }
            on.main.post(() -> {
                if (n != asked) return;
                if (!ready) shown = Look.moves() ? 0 : 1;
                ready = true;
                wake();
            });
        });
    }

    /** Ends what is being shown. A quick player doesn't wait for a piece to arrive, so the same touch counts already. */
    Runnable hurry = () -> { };

    boolean quick() { return true; }

    @Override public final boolean dispatchTouchEvent(android.view.MotionEvent m) {
        if (ready && live && quick() && m.getActionMasked() == android.view.MotionEvent.ACTION_DOWN) hurry.run();
        return ready && super.dispatchTouchEvent(m);
    }

    @Override protected final void onDraw(Canvas c) {
        long now = System.nanoTime();
        float dt = last == 0 ? 1 / 120f : Math.min(.04f, (now - last) / 1e9f);
        last = now;
        // Without motion everything is at its end at once.
        if (!ready) {
            cover(c);
            last = 0;
            return;
        }
        boolean more = tick(Look.moves() ? dt : 1);
        if (shown < 1) {
            shown = Math.min(1, shown + dt / .14f);
            more = true;
            if (cover != null) cover(c);
            c.saveLayerAlpha(null, (int) (255 * shown));
            paint(c);
            c.restore();
            if (shown >= 1) cover = null;
        } else {
            paint(c);
        }
        if (more) postInvalidateOnAnimation();
        else last = 0;
    }

    // -- numbers

    /** What lies behind the picture of the card while the board is being made. */
    void ground(Canvas c) { }

    private void cover(Canvas c) {
        if (live) ground(c);
        if (cover == null) return;
        RectF o = new RectF(0, getHeight() - getWidth() * cardHigh(), getWidth(), getHeight());
        c.save();
        if (lies()) {
            // Only the shape is needed here, and it stands on its short side.
            o = shape();
            c.rotate(90, o.centerX(), o.centerY());
            o = new RectF(o.centerX() - o.height() / 2, o.centerY() - o.width() / 2, o.centerX() + o.height() / 2, o.centerY() + o.width() / 2);
        } else if (live) {
            o = shape();
        }
        p.setColor(-1);
        c.drawBitmap(cover, null, o, p);
        c.restore();
    }

    static float mix(float a, float b, float t) { return a + (b - a) * t; }

    static float clamp(float x, float a, float b) { return Math.max(a, Math.min(b, x)); }

    /** From 0 to 1, slow at both ends. */
    static float smooth(float t) {
        t = clamp(t, 0, 1);
        return t * t * (3 - 2 * t);
    }

    /** From 0 to 1, fast first. */
    static float out(float t) {
        t = 1 - clamp(t, 0, 1);
        return 1 - t * t * t;
    }

    /** Goes towards something like a weight on a spring, from wherever it is. */
    static final class Spring {
        float at, to, speed;
        final float stiff, damp;

        Spring(float stiff, float damp) {
            this.stiff = stiff;
            this.damp = damp;
        }

        void set(float x) {
            at = to = x;
            speed = 0;
        }

        boolean tick(float dt) {
            if (dt > .5f) set(to);
            for (int i = 0; i < 4; i++) {
                speed += (stiff * (to - at) - damp * speed) * dt / 4;
                at += speed * dt / 4;
            }
            float near = Math.max(1e-3f, Math.abs(to) * 1e-3f);
            if (Math.abs(to - at) > near || Math.abs(speed) > near * 20) return true;
            set(to);
            return false;
        }
    }
}
