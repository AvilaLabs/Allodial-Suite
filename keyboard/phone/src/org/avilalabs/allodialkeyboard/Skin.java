package org.avilalabs.allodialkeyboard;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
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
 * Each letter has a round stone, with a little light on its upper edge. Under a finger it comes up and stretches, and its letter grows with it.
 */
final class Skin {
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
    private final Tone tone;
    private final float dp;
    private final TextPaint letter = new TextPaint(Paint.ANTI_ALIAS_FLAG), plain = new TextPaint(Paint.ANTI_ALIAS_FLAG),
        sure = new TextPaint(Paint.ANTI_ALIAS_FLAG), small = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG), mesh = new Paint();
    /** They stay the same as long as nothing is pressed, so they are only drawn anew when they change. */
    private final RenderNode bed = new RenderNode("stones"), signs = new RenderNode("signs");
    private final Path path = new Path();
    private final Stone rest, lifted, green;

    private final Lift[] lifts = new Lift[8];
    private final Pull large = new Pull(.18f, 1), locked = new Pull(.26f, .7f), acts = new Pull(.26f, 1), wide = new Pull(.3f, .72f),
        cursor = new Pull(.26f, .9f), turn = new Pull(.24f, 1), act = new Pull(.24f, .8f), row = new Pull(.24f, .78f);
    private Plan plan, before;
    private Drawable action, last;
    private long then;
    private boolean still = true, moves, moved, fresh = true;
    private float size, tall;

    /** What a stone is made of: a tone that gets a little deeper to its foot, and light along its upper edge. Drawing one makes nothing new. */
    private static final class Stone {
        private final Paint body = new Paint(Paint.ANTI_ALIAS_FLAG), rim = new Paint(Paint.ANTI_ALIAS_FLAG), ground = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int foot, shade, under;
        private final float dp;

        Stone(int top, int foot, float high, int edge, int under, int shade, float dp) {
            body.setShader(new LinearGradient(0, 0, 0, high * dp, top, foot, Shader.TileMode.CLAMP));
            rim.setShader(new LinearGradient(0, 0, 0, 15 * dp, edge, edge & 0xffffff, Shader.TileMode.CLAMP));
            rim.setStyle(Paint.Style.STROKE);
            rim.setStrokeWidth(.9f * dp);
            this.foot = foot;
            this.under = under;
            this.shade = shade;
            this.dp = dp;
        }

        /** `up` is how far it is from the ground, from 0 to 1, and `there` how much of it can be seen. */
        void draw(Canvas c, float left, float top, float right, float bottom, float up, float there) {
            float high = bottom - top, r = Math.min(right - left, high) / 2, in = .45f * dp;
            c.save();
            // The tones begin at its upper edge, wherever that is.
            c.translate(0, top);
            if (up > 0) {
                // The shadow comes from a plain shape under it, since it would take the tones of this one.
                ground.setColor(foot);
                ground.setShadowLayer(10 * dp * up, 0, 4 * dp * up, clear(shade, up * there));
                c.drawRoundRect(left + dp, dp, right - dp, high - dp, r, r, ground);
                ground.clearShadowLayer();
            } else if (under != 0) {
                ground.setColor(clear(under, there));
                c.drawRoundRect(left, dp, right, high + dp, r, r, ground);
            }
            body.setColor(clear(-1, there));
            c.drawRoundRect(left, 0, right, high, r, r, body);
            rim.setColor(clear(-1, there));
            c.drawRoundRect(left + in, in, right - in, high - in, r - in, r - in, rim);
            c.restore();
        }
    }

    Skin(Keys of) {
        this.of = of;
        dp = of.dp;
        tone = of.tone;
        // Light letters on a dark ground look heavier than they are.
        weigh(letter, tone.light ? 400 : 370);
        weigh(plain, tone.light ? 430 : 400);
        weigh(sure, tone.light ? 600 : 560);
        weigh(small, 450);
        rest = new Stone(tone.top, tone.foot, 47, tone.edge, tone.under, 0, dp);
        lifted = new Stone(tone.liftedTop, tone.liftedFoot, 96, tone.edge, 0, tone.shade, dp);
        green = new Stone(tone.greenTop, tone.greenFoot, 47, 0x30ffffff, tone.under, 0, dp);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        line.setStrokeJoin(Paint.Join.ROUND);
        mesh.setColor(-1);
        for (int i = 0; i < lifts.length; i++) lifts[i] = new Lift();
        for (int i = 0; i < 3; i++) offers[i] = new Offer();
        turn.set(1);
        act.set(1);
    }

    private void weigh(TextPaint p, int n) {
        p.setTypeface(of.face);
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

    /** The keyboard comes up for another field. It is there as it should be, and nothing on it has to get there first. */
    void fresh() { fresh = true; }

    /** The row of a long press opens. */
    void open() {
        row.set(0);
        row.to = 1;
    }

    private void plan(Plan now) {
        if (now == plan) return;
        before = plan == null || plan.page == now.page ? null : plan;
        plan = now;
        moved = true;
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
        size = Math.min(of.h * .44f, 24 * dp);
        tall = Math.min(of.h * .62f, 33 * dp);
        small.setTextSize(Math.min(of.h * .19f, 10 * dp));
    }

    // -- a frame

    void draw(Canvas c, boolean stale) {
        plan(of.plan);
        long now = SystemClock.uptimeMillis();
        moves = Look.moves();
        float left = still ? .008f : Math.min(.05f, (now - then) / 1000f);
        if (Build.VERSION.SDK_INT >= 33) left /= Math.max(.1f, ValueAnimator.getDurationScale());
        if (!moves || fresh) left = -1;
        fresh = false;
        then = now;

        boolean gliding = false, moving = false;
        for (Keys.Finger f : of.fingers) {
            gliding |= f.id >= 0 && f.is == Keys.GLIDE;
            moving |= f.id >= 0 && f.is == Keys.CURSOR;
        }
        Typist t = of.typist;
        Drawable does = of.enter();
        if (does != action) {
            last = action;
            action = does;
            act.set(last == null ? 1 : 0);
            act.to = 1;
        }
        large.to = t.shift == Typist.SMALL ? 0 : 1;
        locked.to = t.shift == Typist.LOCKED ? 1 : 0;
        acts.to = wide.to = does == of.go ? 0 : 1;
        cursor.to = moving ? 1 : 0;
        boolean stones = acts.step(left) | wide.step(left) | cursor.step(left) | turn.step(left);
        boolean keys = stones | large.step(left) | locked.step(left) | act.step(left);
        if (turn.v == 1) before = null;

        if (!c.isHardwareAccelerated()) {
            bed(c);
            signs(c);
        } else {
            if (stones || moved || !bed.hasDisplayList()) {
                bed.setPosition(0, 0, of.getWidth(), of.getHeight());
                bed(bed.beginRecording());
                bed.endRecording();
            }
            if (stale || keys || !signs.hasDisplayList()) {
                signs.setPosition(0, 0, of.getWidth(), of.getHeight());
                signs(signs.beginRecording());
                signs.endRecording();
            }
            c.drawRenderNode(bed);
            c.drawRenderNode(signs);
        }
        moved = false;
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

    private void bed(Canvas c) {
        c.drawColor(tone.ground);
        for (int i = 0; i < plan.keys.size(); i++) {
            Plan.Key k = plan.keys.get(i), was = before == null ? k : twin(k);
            stone(c, k, was == null ? k : was, was == null ? 1 : turn.v);
        }
    }

    private void signs(Canvas c) {
        float t = turn.in();
        for (int i = 0; i < plan.keys.size(); i++) {
            Plan.Key k = plan.keys.get(i), was = before == null ? k : twin(k);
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
    private boolean stands(Plan.Key k) { return k.code == ' ' || k.plain && (k.y < 3 && k.y >= 0 || plan.page == Plan.DIGITS); }

    private float gap() { return 2.4f * dp; }

    /** Half of how high a stone is. */
    private float half() { return Math.min(of.h / 2 - 3.2f * dp, 23.5f * dp); }

    /** Half of how wide the big key is. It is round if it only begins a line. If it does something, it gets as wide as there is room. */
    private float actHalf(float across) {
        float most = Math.min(across - gap(), 40 * dp), least = Math.min(half(), most);
        return least + (most - least) * wide.v;
    }

    private float spaceHalf(float across) { return across - gap() - 3 * dp; }

    private void stone(Canvas c, Plan.Key k, Plan.Key was, float t) {
        float f = 1 - t, l = k.left * t + was.left * f, r = k.right * t + was.right * f, x = (l + r) / 2, y = (k.top + k.bottom) / 2, high = half();
        if (k.code == Plan.ENTER) {
            float across = actHalf((r - l) / 2), g = acts.in();
            if (g < 1) rest.draw(c, x - across, y - high, x + across, y + high, 0, 1);
            if (g > 0) green.draw(c, x - across, y - high, x + across, y + high, 0, g);
        } else if (stands(k)) {
            float across = k.code == ' ' ? spaceHalf((r - l) / 2) : (r - l) / 2 - gap();
            rest.draw(c, x - across, y - high, x + across, y + high, 0, 1);
            if (k.code == ' ') mark(c, x, y);
        }
    }

    /** Where the four stones of the mark lie, and where they go while the space bar moves the cursor: into a row. */
    private static final float[] MARK = {-8.2f, -6, 6.3f, -9.5f, 8.8f, 7, -6.7f, 8.5f}, FLAT = {-24, 0, 8, 0, 24, 0, -8, 0};

    private void mark(Canvas c, float x, float y) {
        float t = cursor.v, s = dp * .8f;
        path.rewind();
        for (int i = 0; i < 8; i += 2) {
            if (i == 0) path.moveTo(x + MARK[i] * s, y + MARK[i + 1] * s);
            else path.lineTo(x + MARK[i] * s, y + MARK[i + 1] * s);
        }
        path.close();
        fill.setColor(clear(tone.mid, .2f * (1 - cursor.in())));
        c.drawPath(path, fill);
        line.setStrokeWidth(1.1f * s);
        line.setColor(clear(tone.mid, .55f * (1 - cursor.in())));
        c.drawPath(path, line);
        fill.setColor(clear(tone.mid, .85f));
        for (int i = 0; i < 8; i += 2) {
            c.drawCircle(x + (MARK[i] + (FLAT[i] - MARK[i]) * t) * s, y + (MARK[i + 1] + (FLAT[i + 1] - MARK[i + 1]) * t) * s, 2.7f * s, fill);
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
                int color = Look.mix(tone.ink, tone.onAccent, acts.in());
                if (last != null && last != action && a < .5f) {
                    last.setTint(color);
                    icon(c, last, x, y, s * (1 - .5f * a), (1 - 2 * a) * alpha);
                }
                if (a > .5f) {
                    action.setTint(color);
                    icon(c, action, x, y, s * act.v, (a - .5f) * 2 * alpha);
                }
            }
            case ' ' -> { }
            default -> {
                float l = large.in();
                if (k.letter() && l > 0 && l < 1) {
                    // One is nearly gone before the other comes, so that they aren't read as one sign.
                    if (l < .6f) glyph(c, k.label, x, y, size * (1 - .12f * l), .32f, clear(tone.ink, alpha * (1 - l / .6f)));
                    if (l > .4f) glyph(c, Keys.up(k), x, y, size * (.88f + .12f * l), .36f, clear(tone.ink, alpha * (l - .4f) / .6f));
                } else if (k.code == Plan.TO_DIGITS) {
                    glyph(c, "12", x, y - size * .27f, size * .5f * scale, .36f, clear(tone.mid, alpha));
                    glyph(c, "34", x, y + size * .27f, size * .5f * scale, .36f, clear(tone.mid, alpha));
                } else {
                    boolean word = k.code < 0, over = k.y < 0;
                    glyph(c, k.letter() && l == 1 ? Keys.up(k) : k.label, x, y, size * scale * (word ? .62f : over ? .8f : 1),
                        k.letter() && l == 0 ? .32f : .36f, clear(word || over ? tone.mid : tone.ink, alpha));
                }
                if (k.hint != null && !of.flat() && Set.hints(of.getContext())) {
                    small.setColor(clear(tone.dim, alpha));
                    c.drawText(k.hint, k.right - 11 * dp, k.top + 15 * dp, small);
                }
            }
        }
    }

    private void glyph(Canvas c, String s, float x, float y, float size, float low, int color) {
        if (s.length() == 1 && s.charAt(0) == Plan.SATS) {
            // In a text it is small and stands high. On a key it is as large as the other signs, and in the middle.
            size *= 1.5f;
            low = .66f;
        }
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
        int color = Look.mix(tone.mid, tone.accent, large.in());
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
        float round = round(k, v), at = top(k, round, v);
        lifted.draw(c, x - round, at - round, x + round, y + half(), Math.min(1, v), Look.clamp(v * 1.9f, 0, 1));
        glyph(c, k.letter() && l.large ? Keys.up(k) : k.label, x, at, size + (tall - size) * v, .35f, tone.ink);
    }

    private float round(Plan.Key k, float v) { return (k.right - k.left) / 2 - gap() + 3 * dp * v; }

    /** Where the letter of a stretched stone is. Over the top row there is only as much room as the words need. */
    private float top(Plan.Key k, float round, float v) {
        float y = (k.top + k.bottom) / 2;
        return y + (Math.max(round + 2 * dp, y - Math.min(of.h * .94f, 50 * dp)) - y) * v;
    }

    /** What doesn't write a sign stays where it is, and gets lighter if it has a stone, or else a soft ground. */
    private void flatten(Canvas c, Plan.Key k, float x, float y, float v) {
        float a = Look.clamp(v * 1.4f, 0, 1), across = (k.right - k.left) / 2, high = half();
        if (k.code == Plan.ENTER) {
            across = actHalf(across);
            // Under the finger there is nothing but a little light, so it stays green.
            fill.setColor(clear(tone.light || acts.v < .5f ? 0xffffffff : 0xff000000, .16f * a));
            c.drawRoundRect(x - across, y - high, x + across, y + high, high, high, fill);
        } else if (stands(k)) {
            across = k.code == ' ' ? spaceHalf(across) : across - gap();
            lifted.draw(c, x - across, y - high, x + across, y + high, .5f * Math.min(1, v), a);
            if (k.code == ' ') mark(c, x, y);
        } else {
            across = (k.plain ? across - gap() : Math.min(across - gap(), high)) * (.86f + .14f * v);
            high *= .86f + .14f * v;
            float r = Math.min(across, high);
            fill.setColor(clear(tone.soft, a));
            c.drawRoundRect(x - across, y - high, x + across, y + high, r, r, fill);
        }
        sign(c, k, 1, 1);
    }

    /** The row of a long press comes out of the stone that is risen already. */
    private void row(Canvas c) {
        Plan.Key k = of.held;
        int n = k.more.length;
        float t = row.v, high = of.h * .98f, pad = 4 * dp, x = (k.left + k.right) / 2, r = 21 * dp, top = of.heldTop, bottom = top + high;
        float left = Math.max(dp, (x - r) * (1 - t) + (of.heldLeft - pad) * t);
        float right = Math.min(of.getWidth() - dp, (x + r) * (1 - t) + (of.heldLeft + of.heldW * n + pad) * t);
        lifted.draw(c, left, top, right, bottom, 1, 1);
        if (k.plain && of.preview(k)) {
            // Its shadow doesn't fall on the stone it comes from.
            float round = round(k, 1), at = top(k, round, 1);
            lifted.draw(c, x - round, at - round, x + round, (k.top + k.bottom) / 2 + half(), 0, 1);
            lifted.draw(c, left, top, right, bottom, 0, 1);
        }
        for (int i = 0; i < n; i++) {
            float to = of.heldLeft + (of.slot(i) + .5f) * of.heldW, at = x + (to - x) * t, y = top + high / 2;
            boolean on = i == of.heldAt;
            float a = i == 0 ? 1 : Look.clamp(t * 1.8f - .8f, 0, 1);
            if (on) {
                float half = Math.min(of.heldW / 2 - dp / 2, high / 2 - pad);
                green.draw(c, at - half, top + pad, at + half, bottom - pad, 0, 1);
            }
            int code = k.more[i];
            if (code < 0) {
                Drawable d = code == Plan.SETTINGS ? of.gear : code == Plan.PHONES ? of.board : Set.hand(of.getContext()) == 0 ? of.right : of.wide;
                d.setTint(on ? tone.onAccent : tone.ink);
                icon(c, d, at, y, 24 * dp, a);
                d.setTint(tone.ink);
                continue;
            }
            String s = Keys.sign(code);
            glyph(c, k.letter() && of.large ? s.toUpperCase(Locale.ROOT) : s, at, y, size, .35f, clear(on ? tone.onAccent : tone.ink, a));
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
            word(c, i, i == 1 ? tone.ink : tone.mid);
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
        fill.setColor(tone.soft);
        c.drawRoundRect(middle(i) - half, y - high, middle(i) + half, y + high, high, high, fill);
        if (offers[i].is != null) word(c, i, tone.ink);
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
                colors[i * 4 + s] = clear(tone.accent, s == 0 || s == 3 ? 0 : there * 1.25f);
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
            fill.setColor(tone.accent);
            c.drawCircle(px, py, most * tip, fill);
        }
        return true;
    }
}
