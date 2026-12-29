package org.avilalabs.allodialmessages;

import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;
import java.util.ArrayList;

/**
 * What the games have in common in which something is thrown, shot or flicked. The rules work out where it goes while the finger lets go,
 * so it flies at once, and the move itself is made meanwhile. It fills the whole place and draws its scene in a box above the words.
 */
abstract class FlickView extends GameView {
    static final int REST = 0, FLYING = 1, AFTER = 2;

    int phase;
    Step.Track track;
    /** Seconds since it left the hand, and the next thing that happens. */
    float time;
    int event;
    /** Who made the move that is being shown. */
    boolean ours;
    /** A move of ours is on its way, and the step that says it was made. */
    boolean sent;
    private Step made;
    private float wait;
    private boolean done;
    /** The last flick was too slow to be one, or only a tap. */
    boolean weak, tapped;
    /** Seconds since the last picture, also when nothing moves. What the finger does goes on then. */
    float real;
    private long before;
    final float sp;
    final RectF box = new RectF();
    private float fitted;

    FlickView(MainActivity on) {
        super(on);
        Configuration k = on.getResources().getConfiguration();
        sp = d * Math.min(1.5f, k.fontScale);
    }

    // -- what each of them does

    /** The flight begins. For one that is shown again, `s` has the game before it. */
    abstract void launch(Step s);

    /** Something happened: what, which, which other, and how hard from 0 to 1. */
    abstract void happens(int what, int a, int b, float hard);

    /** How long the end of a flight is looked at, in seconds. */
    abstract float linger();

    /** Whatever else moves. */
    abstract boolean moves(float dt);

    /** How much slower than in the world time runs. */
    float pace() { return 1; }

    // -- the place

    @Override boolean whole() { return true; }

    @Override float high() { return getWidth() == 0 ? 1 : pictured ? box.bottom / getWidth() : getHeight() / (float) getWidth(); }

    @Override float cardHigh() { return 1; }

    @Override float margin() { return 0; }

    @Override boolean scales() { return true; }

    @Override boolean quick() { return false; }

    boolean pictured;

    @Override void picture(String me) { pictured = me != null; }

    boolean lying() { return live && getWidth() > getHeight() * 1.15f; }

    /** The scene lies above the words, or beside them. */
    void lay() {
        float w = getWidth(), h = getHeight();
        if (!live) box.set(0, 0, w, h);
        else if (lying()) box.set(12 * d, 2 * d, w - 330 * d, h - 10 * d);
        else box.set(10 * d, 2 * d, w - 10 * d, h - Math.max(foot, 148 * d));
        if (box.width() > 0 && Math.abs(box.width() - fitted) > 1) fitted = box.width();
    }

    /** The width of the scene, before it is known how high the words are. */
    float boxWide(float w, float h) { return !live ? w : w > h * 1.15f ? w - 342 * d : w - 20 * d; }

    /** The box with round corners. Everything until `restore` is cut to it. */
    void cut(Canvas c) {
        c.save();
        if (!live) return;
        CUT.rewind();
        CUT.addRoundRect(box, 22 * d, 22 * d, Path.Direction.CW);
        c.clipPath(CUT);
    }

    private final Path CUT = new Path();

    /** The colors of the scene from top to bottom, before there is one. */
    abstract int[] colors();

    @Override void ground(Canvas c) {
        lay();
        if (box.isEmpty()) return;
        p.setColor(-1);
        p.setStyle(Paint.Style.FILL);
        p.setShader(new LinearGradient(0, box.top, 0, box.bottom, colors(), null, Shader.TileMode.CLAMP));
        c.drawRoundRect(box, 22 * d, 22 * d, p);
        p.setShader(null);
    }

    // -- a flight

    /** Sends what the finger did. */
    void send(String move) {
        sent = true;
        ours = true;
        made = null;
        out.accept(move);
    }

    /** The rules say how it goes. */
    @Override void fly(Step.Track t) {
        if (!sent || t == null) return;
        track = t;
        begin(null);
    }

    private void begin(Step s) {
        time = 0;
        event = 0;
        done = false;
        phase = FLYING;
        launch(s);
        wake();
    }

    @Override void go(Step s) {
        if (sent && s.mine) {
            made = s;
            // It was only waiting for this, or the flight was never shown.
            if (phase == REST) over();
            return;
        }
        if (s.track == null) {
            ended();
            return;
        }
        ours = s.mine;
        track = s.track;
        begin(s);
    }

    @Override void rest() {
        phase = REST;
        track = null;
        sent = false;
        made = null;
    }

    private void over() {
        sent = false;
        made = null;
        ended();
    }

    @Override final boolean tick(float dt) {
        long now = System.nanoTime();
        real = Look.moves() ? dt : Math.min(.05f, (now - before) / 1e9f);
        before = now;
        lay();
        boolean more = moves(dt);
        if (phase == FLYING) {
            time += dt * pace();
            while (event < track.events.length && track.events[event][0] <= time * 128) {
                int[] e = track.events[event++];
                happens(e[1], e[2], e[3], e[4] / 255f);
            }
            if (time > track.seconds() && event >= track.events.length) {
                phase = AFTER;
                wait = linger();
            }
            return true;
        }
        if (phase == AFTER) {
            wait -= real; // Without motion too, how it ended is there to be seen.
            if (wait > 0) return true;
            // How it ended stays there until the next move, or the game as it is now, has come.
            if (done) return more;
            if (!sent) {
                done = true;
                ended();
            } else if (made != null) {
                done = true;
                over();
            }
            return true;
        }
        return more;
    }

    @Override void refused() {
        rest();
        wake();
    }

    // -- the finger

    /** Whoever has seen enough of how it ended taps, and it goes on. */
    @Override public boolean onTouchEvent(MotionEvent m) {
        if (m.getActionMasked() == MotionEvent.ACTION_DOWN && phase == AFTER && linger() - wait > .35f) wait = 0;
        return super.onTouchEvent(m);
    }

    /** Where it was lately: time, x, y. */
    final ArrayList<float[]> way = new ArrayList<>();
    private long from;

    void follow(MotionEvent m) {
        if (m.getActionMasked() == MotionEvent.ACTION_DOWN) {
            way.clear();
            from = m.getEventTime();
        }
        for (int i = 0; i < m.getHistorySize(); i++) way.add(new float[] {m.getHistoricalEventTime(i) - from, m.getHistoricalX(i), m.getHistoricalY(i)});
        way.add(new float[] {m.getEventTime() - from, m.getX(), m.getY()});
    }

    /** A flick has to be this fast upward, in dp a second. */
    boolean slow(float[] v, float least) {
        float[] a = way.get(0), z = way.get(way.size() - 1);
        weak = v[1] > -least * d;
        tapped = Math.hypot(z[1] - a[1], z[2] - a[2]) < 16 * d;
        return weak;
    }

    /** How fast the finger was over its last tenth of a second. A phone that is busy tells it late, so a short gap is no stop. */
    float[] speed(MotionEvent m) {
        float[] z = way.get(way.size() - 1), a;
        // It can have gone on since it was last heard of.
        if (Math.hypot(m.getX() - z[1], m.getY() - z[2]) > 2 * d) way.add(z = new float[] {m.getEventTime() - from, m.getX(), m.getY()});
        a = z;
        if (m.getEventTime() - from - z[0] > 160) return new float[2];
        for (int i = way.size() - 2; i >= 0 && z[0] - a[0] < 90; i--) a = way.get(i);
        float t = Math.max(8, z[0] - a[0]) / 1000;
        return new float[] {(z[1] - a[1]) / t, (z[2] - a[2]) / t};
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    // -- words in the scene

    private int wght;

    void font(float size, int weight, int color, Paint.Align align) {
        if (wght != weight) p.setTypeface(Stuff.inter(on, weight));
        wght = weight;
        p.setShader(null);
        p.setStyle(Paint.Style.FILL);
        p.setTextSize(size);
        p.setColor(color);
        p.setTextAlign(align);
    }

    /** With `y` as the middle of the letters. */
    void text(Canvas c, String s, float x, float y) { c.drawText(s, x, y + p.getTextSize() * .36f, p); }

    /** The same, not wider than there is room. */
    void text(Canvas c, String s, float x, float y, float most) {
        while (s.length() > 2 && p.measureText(s) > most) s = s.substring(0, s.endsWith("…") ? s.length() - 2 : s.length() - 1).trim() + "…";
        text(c, s, x, y);
    }

    /** A plate that words can be read on, whatever is behind it. */
    void plate(Canvas c, float a, float b, float e, float f, float round) {
        p.setShader(null);
        p.setStyle(Paint.Style.FILL);
        p.setColor(Stuff.clear(color(R.color.main), dark ? .82f : .88f));
        c.drawRoundRect(a, b, e, f, round, round, p);
    }

    /** What something was worth, on a colored plate that jumps up. `a` goes from 0 to 1. */
    void badge(Canvas c, String t, float x, float y, float a, int back, int ink) {
        a = clamp(a, 0, 1.3f);
        if (a <= .01f) return;
        float size = 30 * sp * a;
        font(size, 650, -1, Paint.Align.CENTER);
        float w = Math.max(size * .78f, p.measureText(t) / 2 + 15 * d);
        x = clamp(x, box.left + w + 8 * d, box.right - w - 8 * d);
        Stuff.shadow(c, x, y + 6 * d, w * 1.5f, size * 1.3f, .4f * clamp(a, 0, 1));
        p.setColor(back);
        c.drawRoundRect(x - w, y - size * .78f, x + w, y + size * .78f, size * .78f, size * .78f, p);
        p.setColor(ink);
        text(c, t, x, y);
    }

    /** Says what the finger can do. */
    void hint(Canvas c, String t, float x, float y) {
        font(14 * sp, 550, -1, Paint.Align.CENTER);
        float w = p.measureText(t) / 2 + 14 * d;
        y = Math.min(y, box.bottom - 8 * d - 15 * sp);
        p.setColor(0x73000000);
        c.drawRoundRect(x - w, y - 15 * sp, x + w, y + 15 * sp, 15 * sp, 15 * sp, p);
        p.setColor(-1);
        text(c, t, x, y);
    }
}
