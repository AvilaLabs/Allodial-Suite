package org.avilalabs.allodialmessages;

import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.HapticFeedbackConstants;
import android.view.View;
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

    /** True if it lies on its side in a card. */
    boolean lies() { return false; }

    /** The part of it that is also in the card. */
    RectF core() { return new RectF(0, getHeight() - getWidth() * cardHigh(), getWidth(), getHeight()); }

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

    /** Whether this move was already shown while the finger did it. */
    boolean shown(Step s) { return false; }

    /** A move that wasn't allowed or couldn't be written down. */
    void refused() { rest(); }

    // -- from outside

    final void take(JSONObject e, JSONObject view) {
        this.e = e;
        v = view == null ? new JSONObject() : view;
        done = null;
        rest();
        setContentDescription(Games.name(e.optInt("game")) + ". " + say());
        wake();
    }

    final void step(Step s, Runnable done) {
        this.done = done;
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

    final boolean mine() { return e.optBoolean("first"); }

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

    final int color(int id) { return on.getColor(id); }

    // -- the clock

    @Override protected final void onSizeChanged(int w, int h, int a, int b) { if (w > 0 && h > 0) fit(w, h); }

    @Override protected final void onDraw(Canvas c) {
        long now = System.nanoTime();
        float dt = last == 0 ? 1 / 120f : Math.min(.04f, (now - last) / 1e9f);
        last = now;
        boolean more = tick(dt);
        paint(c);
        if (more) postInvalidateOnAnimation();
        else last = 0;
    }

    // -- numbers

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
