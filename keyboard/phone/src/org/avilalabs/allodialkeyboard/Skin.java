package org.avilalabs.allodialkeyboard;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RenderNode;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.SystemClock;
import android.text.TextPaint;
import android.text.TextUtils;
import java.util.Locale;

/**
 * How the keys look and move. Where they are and what a touch means is not decided here, and nothing here is waited for: a touch counts at
 * once and with the new page, wherever the drawing has got to. The first frame after a touch already shows the key half risen.
 *
 * SHEET has no keys to see, only letters on one surface, which rises under a finger. STONES has a round stone for each letter, which
 * stretches up from under the finger. Green is for one thing at a time: what is chosen in the row of a long press, or else the way of a
 * finger, or else capitals that stay, or else what the big key does if it does more than begin a line.
 */
final class Skin {
    static final int PRESENT = 0, SHEET = 1, STONES = 2;

    /** A number on a spring, moved on once in each frame. */
    private static final class Pull {
        float v, to, speed;
        final float k, damp;

        Pull(float seconds, float ratio) {
            double w = 2 * Math.PI / seconds;
            k = (float) (w * w);
            damp = (float) (2 * ratio * w);
        }

        void set(float x) {
            v = to = x;
            speed = 0;
        }

        /** True as long as it moves. Less than no time means that nothing should be seen moving. */
        boolean step(float left) {
            if (v == to && speed == 0) return false;
            if (left < 0) {
                set(to);
                return false;
            }
            for (; left > 0; left -= .002f) {
                float t = Math.min(left, .002f);
                speed += (k * (to - v) - damp * speed) * t;
                v += speed * t;
            }
            if (Math.abs(to - v) < .004f && Math.abs(speed) < .08f) {
                set(to);
                return false;
            }
            return true;
        }

        float in() { return Look.clamp(v, 0, 1); }
    }

    /** A key that a finger is on, or was on a moment ago. `was` is the same place on the page before, if the key has turned the page. */
    private static final class Lift {
        Plan.Key key, was;
        final Pull up = new Pull(.2f, .62f);
        long at;
        boolean large, on;
    }

    private final Keys of;
    private final boolean stones, light;
    private final float dp;
    private final int ground, stone, raised, onRaised, quiet, soft, ink, mid, dim, accent, onAccent;
    private final TextPaint letter = new TextPaint(Paint.ANTI_ALIAS_FLAG), plain = new TextPaint(Paint.ANTI_ALIAS_FLAG),
        sure = new TextPaint(Paint.ANTI_ALIAS_FLAG), small = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), mesh = new Paint();
    private final RenderNode base = new RenderNode("keys");
    private final Path path = new Path();
    private final Matrix spot = new Matrix();
    private final LinearGradient rise;

    private final Lift[] lifts = new Lift[8];
    private final Pull large = new Pull(.18f, 1), locked = new Pull(.26f, .7f), green = new Pull(.26f, 1), wide = new Pull(.3f, .72f),
        cursor = new Pull(.26f, .9f), turn = new Pull(.24f, 1), act = new Pull(.24f, .8f), row = new Pull(.24f, .78f);
    private Plan plan, before;
    private Drawable action, last;
    private long then;
    private boolean still = true, moves;
    private float size, tall;

    Skin(Keys of, int kind) {
        this.of = of;
        stones = kind == STONES;
        dp = of.dp;
        light = of.light;
        ground = ground(kind, light);
        ink = of.ink;
        dim = of.dim;
        accent = of.accent;
        onAccent = of.onAccent;
        // The dark one isn't the light one turned around: its stones lie deeper than the ground, and what rises comes into the light.
        if (light) {
            stone = 0xfff1f1f1;
            raised = stones ? 0xff0d0d0d : 0xffe6e6e6;
            onRaised = stones ? 0xffffffff : ink;
            quiet = 0xffececec;
            soft = 0xffdcdcdc;
            mid = 0xff5d5d5d;
        } else {
            stone = 0xff0d0d0d;
            raised = stones ? 0xffececec : 0xff303030;
            onRaised = stones ? 0xff0d0d0d : 0xffffffff;
            quiet = stones ? 0xff0d0d0d : 0xff212121;
            soft = 0xff3a3a3a;
            mid = 0xffa6a6a6;
        }
        // Light letters on a dark ground look heavier than they are.
        weigh(letter, (stones ? 400 : 350) - (light ? 0 : 30));
        weigh(plain, light ? 430 : 400);
        weigh(sure, light ? 600 : 560);
        weigh(small, 450);
        of.delete.setTint(mid);
        rise = new LinearGradient(0, -14 * dp, 0, 0, raised, raised & 0xffffff, Shader.TileMode.CLAMP);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        mesh.setColor(-1);
        for (int i = 0; i < lifts.length; i++) lifts[i] = new Lift();
        for (int i = 0; i < 3; i++) offers[i] = new Offer();
        turn.set(1);
        act.set(1);
    }

    static int ground(int kind, boolean light) { return light ? 0xffffffff : kind == STONES ? 0xff1c1c1c : 0xff0d0d0d; }

    private void weigh(TextPaint p, int n) {
        p.setTypeface(of.face());
        p.setFontVariationSettings("'wght' " + n);
        p.setTextAlign(Paint.Align.CENTER);
    }

    // -- what happens

    /** A finger has come down on a key, or has gone on to it. */
    void down(Plan.Key k, boolean capital) {
        if (k == null) return;
        Lift l = null;
        for (Lift o : lifts) if (o.key == k) l = o;
        if (l == null) for (Lift o : lifts) if (o.key == null) l = o;
        if (l == null) {
            l = lifts[0];
            for (Lift o : lifts) if (o.at < l.at) l = o;
        }
        l.key = k;
        l.was = null;
        l.on = true;
        l.at = SystemClock.uptimeMillis();
        l.large = capital;
        // The first frame shows it on its way already. The same letter twice is seen twice.
        l.up.v = .55f;
        l.up.speed = 4;
        l.up.to = 1;
        of.invalidate();
    }

    void up(Plan.Key k) {
        if (k == null) return;
        for (Lift l : lifts) if (l.key == k || l.was == k) l.on = false;
        of.invalidate();
    }

    void none() {
        for (Lift l : lifts) l.on = false;
    }

    /** The row of a long press opens. */
    void open() {
        row.set(0);
        row.to = 1;
    }

    private void plan(Plan now) {
        if (now == plan) return;
        before = plan == null || plan.page == now.page ? null : plan;
        plan = now;
        for (Lift l : lifts) {
            if (l.key == null || now.keys.contains(l.key)) continue;
            Plan.Key old = l.key;
            l.key = null;
            for (Plan.Key k : now.keys) if (!k.plain && k.x == old.x && k.y == old.y && k.w == old.w) l.key = k;
            if (l.was == null) l.was = old;
            if (l.key == null) l.on = false;
        }
        turn.set(before == null ? 1 : 0);
        turn.to = 1;
        size = Math.min(of.h * (stones ? .44f : .48f), (stones ? 24 : 27) * dp);
        tall = Math.min(of.h * .66f, 36 * dp);
        small.setTextSize(Math.min(of.h * .19f, 10 * dp));
    }

    // -- a frame

    void draw(Canvas c, boolean stale) {
        plan(of.plan);
        long now = SystemClock.uptimeMillis();
        moves = Look.moves();
        float left = still ? .008f : Math.min(.05f, (now - then) / 1000f);
        if (Build.VERSION.SDK_INT >= 33) left /= Math.max(.1f, ValueAnimator.getDurationScale());
        if (!moves) left = -1;
        then = now;

        boolean gliding = false, moving = false;
        for (Keys.Finger f : of.fingers) {
            gliding |= f.id >= 0 && f.is == Keys.GLIDE;
            moving |= f.id >= 0 && f.is == Keys.CURSOR;
        }
        Typist t = of.typist;
        Drawable does = of.enter();
        boolean more = does != of.go;
        if (does != action) {
            last = action;
            action = does;
            act.set(last == null ? 1 : 0);
            act.to = 1;
        }
        large.to = t.shift == Typist.SMALL ? 0 : 1;
        locked.to = t.shift == Typist.LOCKED ? 1 : 0;
        green.to = more && !gliding && of.held == null && t.shift != Typist.LOCKED ? 1 : 0;
        wide.to = more ? 1 : 0;
        cursor.to = moving ? 1 : 0;
        boolean keys = large.step(left) | locked.step(left) | green.step(left) | wide.step(left) | cursor.step(left) | turn.step(left)
            | act.step(left);
        if (turn.v == 1) before = null;

        if (!c.isHardwareAccelerated()) {
            all(c);
        } else {
            if (stale || keys || !base.hasDisplayList()) {
                base.setPosition(0, 0, of.getWidth(), of.getHeight());
                all(base.beginRecording());
                base.endRecording();
            }
            c.drawRenderNode(base);
        }
        // One frame more after the last movement, which shows where everything has come to rest.
        boolean busy = keys | offers(c, left);
        for (Lift l : lifts) {
            if (l.key == null) continue;
            // It is seen for a moment, however short the touch was.
            boolean stays = l.on || now - l.at < 70;
            l.up.to = stays ? 1 : 0;
            busy |= l.up.step(left) | !l.on;
            if (!stays && l.up.v < .03f) l.key = l.was = null;
            else lift(c, l);
        }
        busy |= trail(c, now, gliding);
        if (of.held != null) {
            busy |= row.step(left);
            row(c);
        }
        still = !busy;
        if (busy) of.postInvalidateOnAnimation();
    }

    private void all(Canvas c) {
        c.drawColor(ground);
        float t = turn.in();
        for (int i = 0; i < plan.keys.size(); i++) {
            Plan.Key k = plan.keys.get(i), was = before == null ? k : twin(k);
            shape(c, k, was == null ? k : was, was == null ? 1 : turn.v);
            if (before == null || was != null && same(was, k)) sign(c, k, 1, 1);
            else if (t > .3f) sign(c, k, (t - .3f) / .7f, .7f + .3f * t);
        }
        if (before != null && t < .5f) {
            for (int i = 0; i < before.keys.size(); i++) {
                Plan.Key k = before.keys.get(i);
                boolean stays = false;
                for (int j = 0; j < plan.keys.size(); j++) stays |= same(plan.keys.get(j), k);
                if (!stays) sign(c, k, 1 - 2 * t, 1 - .3f * t);
            }
        }
        if (of.typist.secret && of.typist.offer[1] == null && !of.typist.quiet) {
            Keys.draw(c, of.lock, of.getWidth() / 2f, of.strip / 2f + 2 * dp, 18 * dp);
        }
        of.beside(c);
    }

    private static boolean same(Plan.Key a, Plan.Key b) { return a.code == b.code && a.x == b.x && a.y == b.y && a.w == b.w; }

    /** The key of the page before that this one comes from: the one that lies nearest in its row. */
    private Plan.Key twin(Plan.Key k) {
        Plan.Key best = null;
        float far = 1.2f;
        for (int i = 0; i < before.keys.size(); i++) {
            Plan.Key b = before.keys.get(i);
            float d = Math.abs(b.x + b.w / 2 - k.x - k.w / 2);
            if (b.y == k.y && d < far) {
                far = d;
                best = b;
            }
        }
        return best;
    }

    /** Whether something is seen of the key itself, and not only what is on it. */
    private boolean stands(Plan.Key k) { return k.code == ' ' || stones && k.plain && (k.y < 3 && k.y >= 0 || plan.page == Plan.DIGITS); }

    private float gap() { return 2.4f * dp; }

    /** Half of how high a stone is. */
    private float half() { return Math.min(of.h / 2 - 3.2f * dp, 23.5f * dp); }

    private float spaceHalf() { return stones ? half() : Math.min(of.h * .36f, 20 * dp); }

    /** Half of how wide the big key is. It is round if it only begins a line. If it does something, it gets as wide as there is room. */
    private float actHalf(float across) {
        float most = Math.min(across - gap(), (stones ? 40 : 27) * dp), least = Math.min(actHigh(), most);
        return least + (most - least) * wide.v;
    }

    private float actHigh() { return stones ? half() : Math.min(of.h / 2 - 3.2f * dp, 22 * dp); }

    private void shape(Canvas c, Plan.Key k, Plan.Key was, float t) {
        float f = 1 - t, l = k.left * t + was.left * f, r = k.right * t + was.right * f, x = (l + r) / 2, y = (k.top + k.bottom) / 2;
        if (k.code == Plan.ENTER) {
            float across = actHalf((r - l) / 2), high = actHigh();
            fill.setColor(Look.mix(quiet, accent, green.in()));
            c.drawRoundRect(x - across, y - high, x + across, y + high, high, high, fill);
            return;
        }
        if (!stands(k)) return;
        boolean space = k.code == ' ';
        float high = space ? spaceHalf() : half(), across = (r - l) / 2 - gap() - (space ? 3 * dp : 0), round = Math.min(high, across);
        fill.setColor(space ? quiet : stone);
        c.drawRoundRect(x - across, y - high, x + across, y + high, round, round, fill);
        if (space) mark(c, x, y);
    }

    /** Where the four stones of the mark lie, and where they go while the space bar moves the cursor: into a row. */
    private static final float[] MARK = {-8.2f, -6, 6.3f, -9.5f, 8.8f, 7, -6.7f, 8.5f}, FLAT = {-24, 0, 8, 0, 24, 0, -8, 0};

    private void mark(Canvas c, float x, float y) {
        float t = cursor.v, s = dp * .6f;
        path.rewind();
        for (int i = 0; i < 8; i += 2) {
            if (i == 0) path.moveTo(x + MARK[i] * s, y + MARK[i + 1] * s);
            else path.lineTo(x + MARK[i] * s, y + MARK[i + 1] * s);
        }
        path.close();
        fill.setColor(clear(dim, .22f * (1 - cursor.in())));
        c.drawPath(path, fill);
        fill.setColor(Look.mix(dim, ground, .25f - .25f * cursor.in()));
        for (int i = 0; i < 8; i += 2) {
            c.drawCircle(x + (MARK[i] + (FLAT[i] - MARK[i]) * t) * s, y + (MARK[i + 1] + (FLAT[i + 1] - MARK[i + 1]) * t) * s, 3.1f * s, fill);
        }
    }

    private static int clear(int color, float a) { return color & 0xffffff | Math.round((color >>> 24) * Look.clamp(a, 0, 1)) << 24; }

    /** What is on a key. */
    private void sign(Canvas c, Plan.Key k, float alpha, float scale) {
        float x = (k.left + k.right) / 2, y = (k.top + k.bottom) / 2, s = Math.min(24 * dp, of.h * .5f) * scale;
        // The keys step back while the space bar moves the cursor.
        alpha *= 1 - .8f * cursor.in();
        switch (k.code) {
            case Plan.SHIFT -> shift(c, x, y, s, alpha);
            case Plan.DELETE -> icon(c, of.delete, x, y, s, alpha);
            case Plan.TO_EMOJI -> icon(c, of.smile, x, y, s, alpha);
            case Plan.ENTER -> {
                float a = act.in();
                int color = Look.mix(ink, onAccent, green.in());
                if (last != null && a < .5f) {
                    last.setTint(color);
                    icon(c, last, x, y, s * (1 - .5f * a), (1 - 2 * a) * alpha);
                }
                if (a > .4f) {
                    action.setTint(color);
                    icon(c, action, x, y, s * act.v, (a - .4f) / .6f * alpha);
                }
            }
            case ' ' -> { }
            default -> {
                float l = large.in();
                if (k.letter() && l > 0 && l < 1) {
                    glyph(c, k.label, x, y, size * (1 - .12f * l), .32f, clear(ink, alpha * (1 - l)));
                    glyph(c, Keys.up(k), x, y, size * (.88f + .12f * l), .36f, clear(ink, alpha * l));
                } else if (k.code == Plan.TO_DIGITS) {
                    glyph(c, "12", x, y - size * .27f, size * .5f * scale, .36f, clear(mid, alpha));
                    glyph(c, "34", x, y + size * .27f, size * .5f * scale, .36f, clear(mid, alpha));
                } else {
                    boolean word = k.code < 0, over = k.y < 0;
                    glyph(c, k.letter() && l == 1 ? Keys.up(k) : k.label, x, y, size * scale * (word ? .62f : over ? .8f : 1),
                        k.letter() && l == 0 ? .32f : .36f, clear(word || over ? mid : ink, alpha));
                }
                if (k.hint != null && !of.flat() && Set.hints(of.getContext())) {
                    small.setColor(clear(dim, alpha));
                    c.drawText(k.hint, k.right - (stones ? 11 : 9) * dp, k.top + (stones ? 15 : 12) * dp, small);
                }
            }
        }
    }

    private void glyph(Canvas c, String s, float x, float y, float size, float low, int color) {
        letter.setTextSize(size);
        letter.setColor(color);
        c.drawText(s, x, y + size * low, letter);
    }

    private static void icon(Canvas c, Drawable d, float x, float y, float s, float alpha) {
        d.setAlpha(Math.round(255 * Look.clamp(alpha, 0, 1)));
        Keys.draw(c, d, x, y, s);
        d.setAlpha(255);
    }

    /** One arrow that fills, and rises from a line if capitals stay. */
    private void shift(Canvas c, float x, float y, float s, float alpha) {
        float u = s / 24, up = locked.v * 1.5f, foot = 6.6f - 1.1f * locked.v;
        path.rewind();
        path.moveTo(x, y + (-7.4f - up) * u);
        path.lineTo(x - 7.2f * u, y - up * u);
        path.lineTo(x - 3.2f * u, y - up * u);
        path.lineTo(x - 3.2f * u, y + (foot - up) * u);
        path.lineTo(x + 3.2f * u, y + (foot - up) * u);
        path.lineTo(x + 3.2f * u, y - up * u);
        path.lineTo(x + 7.2f * u, y - up * u);
        path.close();
        int color = Look.mix(Look.mix(mid, ink, large.in()), accent, locked.in());
        fill.setColor(clear(color, alpha * large.in()));
        c.drawPath(path, fill);
        line.setColor(clear(color, alpha));
        line.setStrokeWidth(1.7f * u);
        c.drawPath(path, line);
        if (locked.v > .05f) c.drawLine(x - 3.4f * u * locked.v, y + 8.2f * u, x + 3.4f * u * locked.v, y + 8.2f * u, line);
    }

    // -- under a finger

    private void lift(Canvas c, Lift l) {
        Plan.Key k = l.key;
        float v = l.up.v, x = (k.left + k.right) / 2, y = (k.top + k.bottom) / 2;
        if (!k.plain || !of.preview(k)) {
            flatten(c, k, x, y, v);
            return;
        }
        float round = stones ? (k.right - k.left) / 2 - gap() + 3 * dp * v : 22 * dp;
        // Over the top row there is only as much room as the words need.
        float to = Math.max(round + 2 * dp, y - Math.min(of.h * .94f, 50 * dp)), at = y + (to - y) * v;
        String s = k.letter() && l.large ? Keys.up(k) : k.label;
        if (stones) {
            float a = Look.clamp(v * 1.6f, 0, 1);
            fill.setColor(Look.mix(stone, raised, a));
            c.drawRoundRect(x - round, at - round, x + round, y + half(), round, round, fill);
            glyph(c, s, x, at, size + (tall - size) * .8f * v, .35f, Look.mix(ink, onRaised, a));
            return;
        }
        // The surface rises, and its foot goes over into the ground again.
        float r = 22 * dp * (.8f + .2f * v), head = Look.clamp(x, r + dp, of.getWidth() - r - dp), foot = k.bottom;
        spot.setTranslate(0, foot);
        rise.setLocalMatrix(spot);
        fill.setShader(rise);
        fill.setAlpha(Math.round(255 * Look.clamp(v * 5, 0, 1)));
        c.drawRoundRect(head - r, at - r, head + r, foot + r, r, r, fill);
        fill.setShader(null);
        fill.setAlpha(255);
        glyph(c, s, x + (head - x) * v, at, size + (tall - size) * v, .35f, onRaised);
    }

    /** What doesn't write a sign gets a soft ground under the finger, and stays where it is. */
    private void flatten(Canvas c, Plan.Key k, float x, float y, float v) {
        float a = Look.clamp(v * 1.4f, 0, 1), g = .86f + .14f * v, across = (k.right - k.left) / 2 - gap(), high = half();
        boolean acts = k.code == Plan.ENTER, space = k.code == ' ';
        if (acts) {
            across = actHalf(across + gap());
            high = actHigh();
        } else if (space) {
            across -= 3 * dp;
            high = spaceHalf();
        } else if (!k.plain) {
            across = Math.min(across, high);
        }
        // What has a shape keeps it.
        if (stands(k) || acts) g = 1;
        fill.setColor(acts && green.v > .5f ? Look.mix(accent, light ? 0xff000000 : 0xffffffff, .2f * a) : clear(soft, a));
        c.drawRoundRect(x - across * g, y - high * g, x + across * g, y + high * g, Math.min(across, high) * g, Math.min(across, high) * g, fill);
        if (space) mark(c, x, y);
        else sign(c, k, 1, 1);
    }

    /** The row of a long press comes out of the key that is risen already. */
    private void row(Canvas c) {
        Plan.Key k = of.held;
        int n = k.more.length;
        float t = row.v, high = of.h * .98f, pad = 4 * dp, x = (k.left + k.right) / 2, r = 21 * dp;
        float left = Math.max(dp, (x - r) * (1 - t) + (of.heldLeft - pad) * t);
        float right = Math.min(of.getWidth() - dp, (x + r) * (1 - t) + (of.heldLeft + of.heldW * n + pad) * t);
        float top = of.heldTop, bottom = top + high, round = high / 2;
        fill.setColor(light ? 0x14000000 : 0x40000000);
        c.drawRoundRect(left - dp, top, right + dp, bottom + 2 * dp, round, round, fill);
        fill.setColor(raised);
        c.drawRoundRect(left, top, right, bottom, round, round, fill);
        for (int i = 0; i < n; i++) {
            float to = of.heldLeft + (of.slot(i) + .5f) * of.heldW, at = x + (to - x) * t, y = top + high / 2;
            boolean on = i == of.heldAt;
            float a = i == 0 ? 1 : Look.clamp(t * 1.8f - .8f, 0, 1);
            if (on) {
                fill.setColor(accent);
                float half = Math.min(of.heldW / 2 - dp / 2, high / 2 - pad);
                c.drawRoundRect(at - half, top + pad, at + half, bottom - pad, half, half, fill);
            }
            int code = k.more[i];
            if (code < 0) {
                Drawable d = code == Plan.SETTINGS ? of.gear : Set.hand(of.getContext()) == 0 ? of.right : of.wide;
                d.setTint(on ? onAccent : onRaised);
                icon(c, d, at, y, 24 * dp, a);
                d.setTint(ink);
                continue;
            }
            String s = Keys.sign(code);
            glyph(c, k.letter() && of.large ? s.toUpperCase(Locale.ROOT) : s, at, y, size, .35f, clear(on ? onAccent : onRaised, a));
        }
    }

    // -- the words over the keys

    private static final class Offer {
        String is, shown;
        float scale = 1;
        boolean bold;
        /** How far it is from its place, and how much of it is there. */
        final Pull at = new Pull(.24f, .86f), there = new Pull(.2f, 1);
    }

    private final Offer[] offers = new Offer[3];
    private final String[] old = new String[3];
    private final float[] places = new float[3];

    private float middle(int i) { return of.edge() + (i + .5f) * (of.getWidth() - 2 * of.edge()) / 3; }

    private float wordSize() { return Math.min(of.strip * .37f, 16.5f * dp); }

    /** A word that was offered at another place slides from there. One that is new comes up a little, and one that only grew just grows. */
    private boolean offers(Canvas c, float left) {
        Typist t = of.typist;
        boolean busy = false, changed = false;
        for (int i = 0; i < 3; i++) {
            old[i] = offers[i].is;
            places[i] = middle(i) + offers[i].at.v;
            changed |= !TextUtils.equals(t.offer[i], old[i]) || offers[i].bold != (i == 1 && t.auto);
        }
        for (int i = 0; i < 3 && changed; i++) {
            Offer o = offers[i];
            String s = o.is = t.offer[i];
            o.bold = i == 1 && t.auto;
            if (s == null) continue;
            int was = -1;
            for (int j = 0; j < 3; j++) if (s.equals(old[j]) && (was < 0 || j == i)) was = j;
            boolean grew = old[i] != null && (s.startsWith(old[i]) || old[i].startsWith(s));
            if (was >= 0 && was != i) {
                o.at.set(places[was] - middle(i));
                o.at.to = 0;
                o.there.set(1);
            } else if (was < 0 && !grew) {
                o.at.set(0);
                o.there.set(moves ? .35f : 1);
                o.there.to = 1;
            }
            TextPaint p = o.bold ? sure : plain;
            p.setTextSize(wordSize());
            o.shown = i == 0 && t.auto ? "“" + s + "”" : s;
            float room = (of.getWidth() - 2 * of.edge()) / 3 - 14 * dp, wide = p.measureText(o.shown);
            o.scale = wide > room ? Math.max(.75f, room / wide) : 1;
            if (wide * .75f > room) o.shown = TextUtils.ellipsize(o.shown, p, room, TextUtils.TruncateAt.START).toString();
        }
        for (int i = 0; i < 3; i++) {
            Offer o = offers[i];
            if (o.is == null) continue;
            busy |= o.at.step(left) | o.there.step(left);
            word(c, i, i == 1 ? ink : mid);
        }
        return busy;
    }

    private void word(Canvas c, int i, int color) {
        Offer o = offers[i];
        TextPaint p = o.bold ? sure : plain;
        float size = wordSize();
        p.setTextSize(size);
        p.setTextScaleX(o.scale);
        p.setColor(clear(color, o.there.v));
        c.drawText(o.shown, middle(i) + o.at.v, of.strip / 2f + 2 * dp + size * .35f + (1 - o.there.v) * 7 * dp, p);
        p.setTextScaleX(1);
    }

    /** A word that a finger is on. */
    void offer(Canvas c, int i) {
        float half = (of.getWidth() - 2 * of.edge()) / 6 - 3 * dp, high = of.strip / 2f - 5 * dp, y = of.strip / 2f + 2 * dp;
        fill.setColor(light ? 0xffe6e6e6 : 0xff303030);
        c.drawRoundRect(middle(i) - half, y - high, middle(i) + half, y + high, high, high, fill);
        if (offers[i].is != null) word(c, i, ink);
    }

    // -- the way of a finger

    private static final int POINTS = 400, SHOWN = 420;
    private final float[] spine = new float[POINTS * 3], corners = new float[POINTS * 8];
    private final int[] colors = new int[POINTS * 4];
    private final short[] faces = new short[POINTS * 18];
    private int points;

    private void point(float x, float y, float age) {
        if (points == POINTS) return;
        spine[points * 3] = x;
        spine[points * 3 + 1] = y;
        spine[points++ * 3 + 2] = age;
    }

    /** A ribbon that is widest under the finger and gets narrower and fainter to its end. True as long as there is something of it. */
    private boolean trail(Canvas c, long now, boolean on) {
        int n = of.ways;
        float[] way = of.way;
        if (n < 2 || !on && (!of.glided || !moves || now - of.wayEnd > 200)) return false;
        // After the finger has left, the end goes on until it reaches the tip.
        float end = way[n * 3 - 1] + (on ? 0 : (now - of.wayEnd) * 2.1f);
        int from = n - 1;
        while (from > 0 && end - way[from * 3 - 1] < SHOWN) from--;
        points = 0;
        float x0 = of.x0, y0 = of.y0, w = of.w, h = of.h, px = x0 + way[from * 3] * w, py = y0 + way[from * 3 + 1] * h, pa = end - way[from * 3 + 2];
        point(px, py, pa);
        // From the middle of one step to the middle of the next, rounded over the point between them
        float mx = px, my = py, ma = pa;
        for (int i = from + 1; i < n; i++) {
            float x = x0 + way[i * 3] * w, y = y0 + way[i * 3 + 1] * h, a = end - way[i * 3 + 2];
            float ex = (px + x) / 2, ey = (py + y) / 2, ea = (pa + a) / 2;
            int cuts = Math.hypot(ex - mx, ey - my) > 7 * dp ? 4 : 1;
            for (int q = 1; q <= cuts; q++) {
                float t = q / (float) cuts, u = 1 - t;
                point(u * u * mx + 2 * u * t * px + t * t * ex, u * u * my + 2 * u * t * py + t * t * ey, u * u * ma + 2 * u * t * pa + t * t * ea);
            }
            mx = ex;
            my = ey;
            ma = ea;
            px = x;
            py = y;
            pa = a;
        }
        point(px, py, pa);
        // Four corners across: the ribbon itself, and on both sides a little that fades, which makes its edge smooth.
        float most = 5.2f * dp, edge = 1.1f * dp;
        for (int i = 0; i < points; i++) {
            int a = Math.max(0, i - 1), b = Math.min(points - 1, i + 1);
            float dx = spine[b * 3] - spine[a * 3], dy = spine[b * 3 + 1] - spine[a * 3 + 1], d = Math.max(.01f, (float) Math.hypot(dx, dy));
            float there = Look.clamp(1 - spine[i * 3 + 2] / SHOWN, 0, 1), half = most * there;
            for (int s = 0; s < 4; s++) {
                float off = (s < 2 ? -half : half) + (s == 0 ? -edge : s == 3 ? edge : 0);
                corners[i * 8 + s * 2] = spine[i * 3] - dy / d * off;
                corners[i * 8 + s * 2 + 1] = spine[i * 3 + 1] + dx / d * off;
                colors[i * 4 + s] = clear(accent, s == 0 || s == 3 ? 0 : there * 1.25f);
            }
        }
        int f = 0;
        for (int i = 0; i + 1 < points; i++) {
            for (int s = 0; s < 3; s++) {
                int a = i * 4 + s;
                faces[f++] = (short) a;
                faces[f++] = (short) (a + 1);
                faces[f++] = (short) (a + 4);
                faces[f++] = (short) (a + 1);
                faces[f++] = (short) (a + 5);
                faces[f++] = (short) (a + 4);
            }
        }
        c.drawVertices(Canvas.VertexMode.TRIANGLES, points * 8, corners, 0, null, 0, colors, 0, faces, 0, f, mesh);
        float tip = Look.clamp(1 - pa / SHOWN, 0, 1);
        if (tip > .8f) {
            fill.setColor(accent);
            c.drawCircle(px, py, most * tip, fill);
        }
        return true;
    }
}
