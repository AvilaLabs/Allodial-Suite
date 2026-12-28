package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;
import org.json.JSONObject;

/** Eight ball. Everything on the table is measured in millimetres, as in the rules. */
final class PoolView extends GameView {
    private static final float WIDE = 990, LONG = 1980, RAD = 28.575f, EDGE = 104, NOSE = 48;
    private static final float[][] POCKETS = {{-12, -12, 58}, {WIDE + 12, -12, 58}, {-36, LONG / 2, 51}, {WIDE + 36, LONG / 2, 51},
        {-12, LONG + 12, 58}, {WIDE + 12, LONG + 12, 58}};
    private static final int REST = 0, SHOWING = 1, STRIKING = 2, ROLLING = 3;

    /** One millimetre, and where the cloth begins. */
    private float k, ox, oy, tray, strip;
    private Bitmap table, stick, shade;
    private Marbles balls, small;
    private final float[] x = new float[16], y = new float[16];
    private final boolean[] there = new boolean[16];
    /** Balls on their way down: how long already, and into which pocket. */
    private final float[] fall = new float[16];
    private final int[] into = new int[16];

    private int phase, frame, event;
    private float time, angle, pull, back, sideways, up;
    private Step step;
    private boolean sent, bad, spinning, aimed;
    private float ring;
    private final Spring open = new Spring(420, 34);
    /** What the finger holds: 0 nothing, 1 the direction, 2 the cue, 3 the white ball, 4 the spin. */
    private int held;
    private float fx, fy, gone;

    PoolView(MainActivity on) { super(on); }

    /** A shot is worth watching, so only a tap ends it. */
    @Override boolean quick() { return false; }

    @Override float high() { return .105f + .865f * (LONG + 2 * EDGE) / (WIDE + 2 * EDGE); }

    @Override float cardHigh() { return (WIDE + 2 * EDGE) / (LONG + 2 * EDGE); }

    @Override float margin() { return 8 * d; }

    @Override boolean lies() { return true; }

    @Override RectF core() { return k == 0 ? shape() : new RectF(ox - EDGE * k, oy - EDGE * k, ox + (WIDE + EDGE) * k, oy + (LONG + EDGE) * k); }

    @Override RectF shape() {
        float w = getWidth(), t = w * .105f, u = w * .865f;
        return new RectF(0, t, u, t + u / cardHigh());
    }

    @Override void fit(float w, float h) {
        if (live) {
            tray = w * .105f;
            strip = w * .135f;
            k = (w - strip) / (WIDE + 2 * EDGE);
        } else {
            tray = strip = 0;
            k = w / (LONG + 2 * EDGE);
        }
        ox = EDGE * k;
        oy = tray + EDGE * k;
        balls = new Marbles(RAD * k, !live);
        String key = "cue" + Math.round(k * 1e4f) + dark;
        stick = Stuff.kept(key, () -> stick(false));
        shade = Stuff.kept(key + "s", () -> stick(true));
        small = live ? new Marbles(tray * .235f, false) : null;
        int tw = Math.round((WIDE + 2 * EDGE) * k), th = Math.round((LONG + 2 * EDGE) * k);
        table = Stuff.kept("pool" + tw + dark + live, () -> table(tw, th));
    }

    // -- the table

    private Path cushion(boolean lying, boolean far) {
        // The left one above the middle, or the upper one, and the others turned over.
        Path q = new Path();
        if (lying) {
            float[] s = {88, 0, 41, -37, 30, -NOSE, WIDE - 30, -NOSE, WIDE - 41, -37, WIDE - 88, 0};
            for (int i = 0; i < s.length; i += 2) to(q, i, s[i], far ? LONG - s[i + 1] : s[i + 1]);
        } else {
            float m = LONG / 2 - 66;
            float[] s = {0, 88, -37, 41, -NOSE, 30, -NOSE, m + 12, 0, m};
            for (int i = 0; i < s.length; i += 2) to(q, i, far ? WIDE - s[i] : s[i], s[i + 1]);
            q.close();
            for (int i = 0; i < s.length; i += 2) to(q, i, far ? WIDE - s[i] : s[i], LONG - s[i + 1]);
        }
        q.close();
        return q;
    }

    private static void to(Path q, int i, float x, float y) {
        if (i == 0) q.moveTo(x, y);
        else q.lineTo(x, y);
    }

    private Bitmap table(int w, int h) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        int cloth = dark ? 0xff1c5a4a : 0xff2b7d68, wood = dark ? 0xff3d3835 : 0xffcfc3b0;
        float round = live ? 70 * k : 0;
        Path whole = new Path();
        whole.addRoundRect(0, 0, w, h, round, round, Path.Direction.CW);
        c.save();
        c.clipPath(whole);
        c.drawBitmap(Stuff.wood(w, h, wood, 11, d), null, new RectF(0, 0, w, h), q);
        c.scale(k, k);
        c.translate(EDGE, EDGE);
        q.setStyle(Paint.Style.STROKE);
        q.setStrokeWidth(5);
        q.setShader(new LinearGradient(-EDGE, -EDGE, WIDE + EDGE, LONG + EDGE, 0x73ffffff, 0x59000000, Shader.TileMode.CLAMP));
        c.drawRoundRect(-EDGE + 2, -EDGE + 2, WIDE + EDGE - 2, LONG + EDGE - 2, round / k, round / k, q);
        q.setStyle(Paint.Style.FILL);
        // Small marks for aiming.
        q.setShader(null);
        for (int i = 1; i < 8; i++) {
            if (i != 4) for (float a : new float[] {-77, WIDE + 77}) mark(c, q, a, LONG * i / 8);
            if (i < 4) for (float a : new float[] {-77, LONG + 77}) mark(c, q, WIDE * i / 4, a);
        }
        // The bed.
        RectF bed = new RectF(-NOSE, -NOSE, WIDE + NOSE, LONG + NOSE);
        c.drawBitmap(Stuff.cloth((int) (bed.width() * k), (int) (bed.height() * k), cloth, .045f), null, bed, q);
        q.setShader(Stuff.lamp(WIDE, LONG, dark ? .09f : .15f, dark ? .36f : .24f));
        c.drawRect(bed, q);
        q.setShader(null);
        q.setColor(Stuff.clear(-1, .13f));
        c.drawRect(0, LONG * .75f - 1.5f, WIDE, LONG * .75f + 1.5f, q);
        c.drawCircle(WIDE / 2, LONG / 4, 7, q);
        // The shadows of the cushions, longer on the side of the light.
        for (int n = 0; n < 6; n++) {
            q.setColor(Stuff.clear(0, .055f));
            float far = 5 + n * 5;
            for (Path p : new Path[] {cushion(true, false), cushion(false, false)}) {
                p.offset(far * .75f, far);
                c.drawPath(p, q);
            }
            for (Path p : new Path[] {cushion(true, true), cushion(false, true)}) {
                p.offset(-far * .15f, -far * .1f);
                c.drawPath(p, q);
            }
        }
        // The holes.
        for (float[] o : POCKETS) {
            q.setColor(Stuff.shade(wood, dark ? -.42f : -.56f));
            c.drawCircle(o[0], o[1], o[2] + 12, q);
            q.setShader(new RadialGradient(o[0] + 9, o[1] + 14, o[2] * 1.1f, new int[] {0xff0a0a0a, 0xff050505, 0xff1d1c1b},
                new float[] {0, .72f, 1}, Shader.TileMode.CLAMP));
            c.drawCircle(o[0], o[1], o[2], q);
            q.setShader(null);
        }
        for (int i = 0; i < 4; i++) {
            boolean lying = i < 2, far = i % 2 == 1;
            float from = far ? (lying ? LONG : WIDE) : 0, to = far ? from + NOSE : -NOSE;
            int lit = Stuff.shade(cloth, far ? .02f : .10f), deep = Stuff.shade(cloth, far ? .20f : -.10f);
            q.setShader(new LinearGradient(lying ? 0 : from, lying ? from : 0, lying ? 0 : to, lying ? to : 0,
                new int[] {deep, lit, Stuff.shade(cloth, -.20f)}, new float[] {0, .35f, 1}, Shader.TileMode.CLAMP));
            Path p = cushion(lying, far);
            c.drawPath(p, q);
            q.setShader(null);
            q.setStyle(Paint.Style.STROKE);
            q.setStrokeWidth(2.4f);
            q.setColor(Stuff.clear(far ? -1 : 0, far ? dark ? .07f : .18f : .16f));
            c.drawPath(p, q);
            q.setStyle(Paint.Style.FILL);
        }
        c.restore();
        return b;
    }

    private void mark(Canvas c, Paint q, float x, float y) {
        q.setColor(Stuff.clear(0, .22f));
        c.drawCircle(x + 1, y + 2, 8, q);
        q.setColor(dark ? 0xffb9b2a6 : 0xfffaf6ec);
        c.drawCircle(x, y, 7, q);
    }

    // -- the game

    private void read(JSONObject view) {
        String[] all = view.optString("balls").split(" ");
        for (int i = 0; i < 16; i++) {
            boolean is = i < all.length && all[i].contains(",");
            if (is) {
                int c = all[i].indexOf(',');
                float a = Integer.parseInt(all[i].substring(0, c)) / 16f, b = Integer.parseInt(all[i].substring(c + 1)) / 16f;
                // A ball that was put somewhere else shows its number again.
                if (balls != null && (!there[i] || Math.abs(a - x[i]) + Math.abs(b - y[i]) > 3)) balls.straight(i);
                x[i] = a;
                y[i] = b;
            }
            there[i] = is;
            fall[i] = 0;
        }
    }

    @Override void rest() {
        boolean put = sent && !there[0];
        read(v);
        phase = REST;
        step = null;
        sent = false;
        pull = back = 0;
        if (live && turn() && hand()) {
            if (put || !free(x[0], y[0]) || x[0] == 0) {
                x[0] = WIDE / 2;
                y[0] = LONG * .75f;
                settle();
            }
            there[0] = true;
        }
        if (live && turn() && !aimed) aim();
        if (!turn()) aimed = false;
    }

    private boolean hand() { return v.optString("hand").equals("1"); }

    private int group() { return Integer.parseInt(v.optString("group", "0")); }

    /** Whether this one may be hit first. */
    private boolean good(int i) {
        int g = group();
        if (!v.optString("broken").equals("1")) return true;
        if (g == 0) return i != 8;
        if (i != 8) return g == (i < 8 ? 1 : 2);
        for (int b = g == 1 ? 1 : 9; b < (g == 1 ? 8 : 16); b++) if (there[b]) return false;
        return true;
    }

    /** At the nearest ball that may be hit. */
    private void aim() {
        float best = 1e9f;
        aimed = true;
        angle = (float) -Math.PI / 2;
        for (int i = 1; i < 16; i++) {
            if (!there[i] || !good(i)) continue;
            float far = (float) Math.hypot(x[i] - x[0], y[i] - y[0]);
            if (far >= best) continue;
            best = far;
            angle = (float) Math.atan2(y[i] - y[0], x[i] - x[0]);
        }
    }

    @Override void go(Step s) {
        step = s;
        frame = event = 0;
        if (s.track == null) {
            ended();
            return;
        }
        if (sent && s.mine) return; // the cue is on its way
        time = 0;
        read(s.before);
        int[] m = s.move;
        angle = (float) (((long) m[0] << 24 | m[1] << 16 | m[2] << 8 | m[3]) / 4294967296.0 * 2 * Math.PI);
        back = (m[4] << 8 | m[5]) / 65535f;
        x[0] = s.track.at(0, 0, 0) / 16f;
        y[0] = s.track.at(0, 0, 1) / 16f;
        there[0] = true;
        pull = 0;
        phase = SHOWING;
    }

    @Override boolean tick(float dt) {
        boolean more = open.tick(dt);
        for (int i = 0; i < 16; i++) {
            if (fall[i] <= 0) continue;
            more = true;
            fall[i] += dt / .26f;
            if (fall[i] >= 1) fall[i] = 0;
        }
        switch (phase) {
            case SHOWING -> {
                time += dt;
                pull = back * smooth((time - .25f) / .5f);
                if (time > .85f) strike();
                return true;
            }
            case STRIKING -> {
                time += dt;
                float t = time / .075f;
                pull = back * (1 - t * t) - .02f * Math.min(1, t);
                if (t < 1) return true;
                pull = -.02f;
                if (step == null) return true; // the shot is still being worked out
                phase = ROLLING;
                time = 0;
                sound(Tones.STRIKE, .3f + .7f * back, 1);
                feel(back > .5f);
                return true;
            }
            case ROLLING -> {
                roll(dt);
                return true;
            }
            default -> {
                if (!hand() || !turn() || held == 3) return more;
                ring += dt;
                return true;
            }
        }
    }

    private void strike() {
        phase = STRIKING;
        time = 0;
    }

    private void roll(float dt) {
        Step.Track t = step.track;
        time += dt;
        int to = Math.min((int) (time * 128), t.count - 1);
        for (; frame < to; frame++)
            for (int i = 0; i < 16; i++)
                if (t.at(frame, i, 0) != Step.Track.NOWHERE)
                    balls.roll(i, t.at(frame, i, 2) / RAD / 128, t.at(frame, i, 3) / RAD / 128, t.at(frame, i, 4) / RAD / 128);
        while (event < t.events.length && t.events[event][0] <= time * 128) {
            int[] e = t.events[event++];
            float hard = e[4] / 255f;
            switch (e[1]) {
                case Step.Track.BALL -> sound(Tones.CLICK, Math.min(1, .06f + hard * 1.3f), .94f + .1f * (e[2] % 3) / 3);
                case Step.Track.CUSHION -> sound(Tones.THUMP, Math.min(.8f, hard), 1);
                case Step.Track.POCKET -> {
                    sound(Tones.POCKET, .5f + hard * .5f, 1);
                    feel(false);
                    fall[e[2]] = .01f;
                    into[e[2]] = e[3];
                }
                default -> { }
            }
        }
        for (int i = 0; i < 16; i++) {
            there[i] = t.at(to, i, 0) != Step.Track.NOWHERE;
            if (!there[i]) continue;
            x[i] = t.between(time, i, 0) / 16;
            y[i] = t.between(time, i, 1) / 16;
        }
        if (time > t.seconds() + .3f) {
            phase = REST;
            sent = false;
            aimed = false;
            ended();
        }
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (table == null) return;
        c.save();
        if (!live) {
            c.translate(0, getHeight());
            c.rotate(-90);
        } else {
            tray(c);
        }
        p.setShader(null);
        p.setColor(-1);
        c.drawBitmap(table, ox - EDGE * k, oy - EDGE * k, p);
        float sx = live ? 9 : 12, sy = live ? 12 : -9;
        for (int i = 0; i < 16; i++) {
            if (!there[i]) continue;
            Stuff.shadow(c, sx(x[i] + sx), sy(y[i] + sy), RAD * k * 1.5f, RAD * k * 1.5f, .62f);
            Stuff.shadow(c, sx(x[i] + sx * .2f), sy(y[i] + sy * .2f), RAD * k * 1.22f, RAD * k * 1.22f, .5f);
        }
        boolean mine = phase == REST && turn();
        if (mine && there[0] && !(hand() && held == 3)) line(c);
        for (int i = 15; i >= 0; i--) {
            if (fall[i] > 0) {
                float t = fall[i], q = out(t * 1.6f);
                float[] o = POCKETS[into[i]];
                balls.draw(c, i, sx(mix(x[i], o[0], q)), sy(mix(y[i], o[1], q)), 1 - .3f * t, 1 - smooth(t * 1.7f - .7f));
                continue;
            }
            if (!there[i]) continue;
            if (phase == ROLLING) blur(c, i);
            balls.draw(c, i, sx(x[i]), sy(y[i]), 1, 1);
        }
        if (mine && hand()) hold(c);
        if (phase == SHOWING || phase == STRIKING || mine && there[0] && held != 3) {
            float seen = phase == SHOWING ? smooth(time / .25f) : 1;
            c.save();
            if (live) c.clipRect(-8 * d, core().top - 8 * d, core().right + 2 * d, getHeight() + 6 * d);
            c.translate(sx(x[0]), sy(y[0]));
            c.scale(k, k);
            c.rotate((float) Math.toDegrees(angle) + 90);
            c.translate(sideways * RAD / 160, 0);
            cue(c, RAD + 9 + pull * 300, 1, seen);
            c.restore();
        } else if (phase == ROLLING && time < .3f) {
            c.save();
            if (live) c.clipRect(-8 * d, core().top - 8 * d, core().right + 2 * d, getHeight() + 6 * d);
            c.scale(k, k);
            c.translate(step.track.at(0, 0, 0) / 16f + ox / k, step.track.at(0, 0, 1) / 16f + oy / k);
            c.rotate((float) Math.toDegrees(angle) + 90);
            cue(c, RAD + 3 + time * 60, 1, 1 - time / .3f);
            c.restore();
        }
        c.restore();
        if (live) {
            strip(c);
            if (open.at > .004f) spin(c);
        }
    }

    private float sx(float x) { return ox + x * k; }

    private float sy(float y) { return oy + y * k; }

    /** A fast ball is seen in more than one place. */
    private void blur(Canvas c, int i) {
        Step.Track t = step.track;
        if (time < 1 / 60f || time > t.seconds()) return;
        float a = t.between(time - 1 / 90f, i, 0) / 16, b = t.between(time - 1 / 90f, i, 1) / 16, far = (float) Math.hypot(a - x[i], b - y[i]);
        if (far < RAD * .7f) return;
        for (int n = 3; n > 0; n--) balls.draw(c, i, sx(mix(x[i], a, n / 4f)), sy(mix(y[i], b, n / 4f)), 1, .30f - n * .06f);
    }

    /** The cue from its tip downwards, in millimetres. */
    private void cue(Canvas c, float from, float wide, float seen) {
        RectF b = new RectF();
        p.setShader(null);
        p.setColor(-1);
        p.setAlpha((int) (90 * seen));
        b.set(-40 * wide + 9, from + 14, 40 * wide + 9, from + CUE + 14);
        c.drawBitmap(shade, null, b, p);
        p.setAlpha((int) (255 * seen));
        b.set(-20 * wide, from, 20 * wide, from + CUE);
        c.drawBitmap(stick, null, b, p);
        p.setAlpha(255);
    }

    private static final float CUE = 1350;

    /** Turned from pale wood and dark wood, once with its light and once only its shadow. */
    private Bitmap stick(boolean shadow) {
        float wide = shadow ? 80 : 40;
        int w = Math.max(8, Math.round(wide * k)), h = Math.round(CUE * k);
        int[] px = new int[w * h];
        for (int j = 0; j < h; j++) {
            float at = (j + .5f) / k, half = 5.5f + 7.5f * at / 1330, end = at > 1330 ? 1 - (at - 1330) / 20 : 1;
            half *= (float) Math.sqrt(Math.max(0, end));
            int color = at < 7 ? 0xff3a7f9c : at < 31 ? 0xfff6f2ea : at < 821 ? dark ? 0xffd9c9a8 : 0xffe9d9b8 : at < 833 ? 0xfff2eee4
                : at > 1120 && at < 1128 ? 0xffd8d2c4 : 0xff26312e;
            for (int i = 0; i < w; i++) {
                float a = ((i + .5f) / w - .5f) * wide, seen = shadow ? smooth((half + 20 - Math.abs(a)) / 30) * smooth(at / 24) : clamp((half - Math.abs(a)) * k + .5f, 0, 1);
                if (seen <= 0) continue;
                float n = clamp(a / half, -1, 1), l = .62f + .5f * (float) Math.sqrt(1 - n * n) - .28f * n;
                float shine = .5f * (float) Math.pow(Math.max(0, 1 - Math.abs(n + .35f) * 1.6f), 3);
                int lit = Stuff.shade(Stuff.blend(0xff000000, color, clamp(l, 0, 1)), shine);
                px[j * w + i] = shadow ? (int) (255 * seen) << 24 : Stuff.clear(lit, seen);
            }
        }
        return Stuff.of(px, w, h);
    }

    /** Where the white ball would go, and the one it meets. */
    private void line(Canvas c) {
        float a = (float) Math.cos(angle), b = (float) Math.sin(angle), far = 1e9f;
        int hit = -1;
        for (int i = 1; i < 16; i++) {
            if (!there[i]) continue;
            float u = x[i] - x[0], w = y[i] - y[0], along = u * a + w * b, off = u * b - w * a, in = 4 * RAD * RAD - off * off;
            if (along <= 0 || in <= 0) continue;
            float t = along - (float) Math.sqrt(in);
            if (t < far) {
                far = t;
                hit = i;
            }
        }
        float wall = Math.min(a > 0 ? (WIDE - RAD - x[0]) / a : a < 0 ? (RAD - x[0]) / a : 1e9f, b > 0 ? (LONG - RAD - y[0]) / b : b < 0 ? (RAD - y[0]) / b : 1e9f);
        if (wall < far) {
            far = wall;
            hit = -1;
        }
        float gx = x[0] + a * far, gy = y[0] + b * far;
        boolean good = hit < 0 || good(hit);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(4.2f * k);
        p.setColor(Stuff.clear(-1, .85f));
        if (far > RAD * 2) c.drawLine(sx(x[0] + a * (RAD + 8)), sy(y[0] + b * (RAD + 8)), sx(gx - a * RAD), sy(gy - b * RAD), p);
        p.setStrokeWidth(3.4f * k);
        p.setColor(Stuff.clear(good ? -1 : 0xffffb3ab, .95f));
        c.drawCircle(sx(gx), sy(gy), (RAD - 1.5f) * k, p);
        if (hit > 0 && !good) {
            float s = RAD * .36f;
            c.drawLine(sx(gx - s), sy(gy - s), sx(gx + s), sy(gy + s), p);
            c.drawLine(sx(gx - s), sy(gy + s), sx(gx + s), sy(gy - s), p);
        } else if (hit > 0) {
            float nx = (x[hit] - gx) / (2 * RAD), ny = (y[hit] - gy) / (2 * RAD), full = nx * a + ny * b;
            float l = RAD + 40 + 190 * full;
            c.drawLine(sx(x[hit] + nx * (RAD + 5)), sy(y[hit] + ny * (RAD + 5)), sx(x[hit] + nx * l), sy(y[hit] + ny * l), p);
            float tx = a - nx * full, ty = b - ny * full, s = (float) Math.hypot(tx, ty);
            if (s > .06f) {
                p.setColor(Stuff.clear(-1, .5f));
                float m = RAD + 130 * s;
                c.drawLine(sx(gx + tx / s * RAD), sy(gy + ty / s * RAD), sx(gx + tx / s * m), sy(gy + ty / s * m), p);
            }
        }
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setStyle(Paint.Style.FILL);
    }

    /** The white ball can be moved. */
    private void hold(Canvas c) {
        float w = held == 3 ? 1.9f : 1.55f + .12f * (float) Math.sin(ring * 4);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(5 * k);
        p.setColor(Stuff.clear(bad ? 0xffff8a7d : -1, .8f));
        c.drawCircle(sx(x[0]), sy(y[0]), RAD * k * w, p);
        p.setStyle(Paint.Style.FILL);
    }

    /** What each side still has to pocket. */
    private void tray(Canvas c) {
        float w = getWidth() - strip, h = tray * .46f, one = w / 16.6f;
        int g = group();
        for (int s = 0; s < 2; s++) {
            int kind = g == 0 ? 0 : s == 0 ? g : 3 - g;
            for (int i = 0; i < 7; i++) {
                float a = s == 0 ? one * .62f + i * one : w - one * .62f - i * one;
                int ball = (kind == 2 ? 9 : 1) + i;
                if (kind != 0 && (there[ball] || fall[ball] > 0)) {
                    small.draw(c, ball, a, h, 1, 1);
                    continue;
                }
                p.setColor(Stuff.clear(color(R.color.ink), .09f));
                c.drawCircle(a, h, tray * (kind == 0 ? .2f : .1f), p);
            }
        }
        small.draw(c, 8, w / 2, h, 1, there[8] ? 1 : .2f);
    }

    /** On the right: where to hit the white ball, and how hard. */
    private void strip(Canvas c) {
        float w = strip * .74f, a = getWidth() - w / 2 - strip * .04f, seen = turn() ? 1 : .35f;
        float r = w * .5f, top = tray + r;
        p.setColor(color(R.color.on));
        c.drawCircle(a, top, r, p);
        ball(c, a, top, r * .74f, seen);
        dot(c, a, top, r * .74f, seen);
        float from = top + r + w * .3f, to = getHeight() - 2 * d;
        RectF b = new RectF(a - w / 2, from, a + w / 2, to);
        p.setColor(color(R.color.on));
        c.drawRoundRect(b, w / 2, w / 2, p);
        c.save();
        Path q = new Path();
        q.addRoundRect(b, w / 2, w / 2, Path.Direction.CW);
        c.clipPath(q);
        float way = pullLength(), at = Math.max(0, held == 2 || phase != REST ? pull : 0) * way;
        p.setColor(Stuff.clear(color(R.color.accent), .16f + .5f * at / way));
        c.drawRect(b.left, from, b.right, from + at + w * .5f, p);
        p.setColor(Stuff.clear(color(R.color.ink), .16f));
        for (int i = 1; i < 10; i++) {
            float l = i == 5 ? .30f : .16f, t = from + w * .5f + way * i / 10;
            c.drawRect(b.left + w * .12f, t, b.left + w * (.12f + l), t + d, p);
            c.drawRect(b.right - w * (.12f + l), t, b.right - w * .12f, t + d, p);
        }
        c.translate(a, from + w * .5f + at);
        float s = (to - from) / 1250;
        c.scale(s, s);
        cue(c, 0, 1.5f, seen);
        c.restore();
    }

    private float pullLength() { return (getHeight() - tray) * .55f; }

    private void ball(Canvas c, float x, float y, float r, float seen) {
        p.setColor(-1);
        p.setShader(new RadialGradient(x - r * .3f, y - r * .4f, r * 1.7f, new int[] {Stuff.clear(0xffffffff, seen), Stuff.clear(0xffefebe1, seen),
            Stuff.clear(0xffa39f96, seen)}, new float[] {0, .45f, 1}, Shader.TileMode.CLAMP));
        c.drawCircle(x, y, r, p);
        p.setShader(null);
    }

    private void dot(Canvas c, float x, float y, float r, float seen) {
        p.setColor(Stuff.clear(mine(false), seen));
        c.drawCircle(x + sideways / 100 * r * .62f, y - up / 100 * r * .62f, Math.max(r * .1f, 2.5f * d), p);
    }

    private static int mine(boolean dark) { return FourView.mine(dark); }

    private void spin(Canvas c) {
        float t = open.at, w = core().width(), r = w * .3f * (.8f + .2f * t), a = w / 2, b = tray + core().height() * .5f;
        p.setColor(Stuff.clear(0, .5f * clamp(t, 0, 1)));
        c.drawRoundRect(core(), 70 * k, 70 * k, p);
        Stuff.shadow(c, a + r * .1f, b + r * .2f, r * 1.4f, r * 1.4f, .6f * t);
        ball(c, a, b, r, clamp(t, 0, 1));
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(d);
        p.setColor(Stuff.clear(0, .13f * t));
        c.drawCircle(a, b, r * .62f, p);
        c.drawLine(a - r * .62f, b, a + r * .62f, b, p);
        c.drawLine(a, b - r * .62f, a, b + r * .62f, p);
        p.setStyle(Paint.Style.FILL);
        dot(c, a, b, r, clamp(t, 0, 1));
        p.setColor(Stuff.clear(-1, .92f * clamp(t, 0, 1)));
        p.setTextSize(15 * d);
        p.setTextAlign(Paint.Align.CENTER);
        String say = Math.abs(up) + Math.abs(sideways) < 8 ? "Where the cue hits" : (up > 25 ? "Rolls after it" : up < -25 ? "Comes back" : "")
            + (Math.abs(sideways) > 25 ? (Math.abs(up) > 25 ? ", " : "") + (sideways > 0 ? "turns right" : "turns left") : "");
        if (say.startsWith("t")) say = "T" + say.substring(1);
        c.drawText(say.isEmpty() ? "A little spin" : say, a, b + r + 34 * d, p);
        p.setTextAlign(Paint.Align.LEFT);
    }

    // -- the finger

    private boolean free(float a, float b) {
        for (int i = 1; i < 16; i++) if (there[i] && Math.hypot(x[i] - a, y[i] - b) < 2 * RAD + .2f) return false;
        return a >= RAD + .2f && a <= WIDE - RAD - .2f && b >= RAD + .2f && b <= LONG - RAD - .2f;
    }

    /** Next to the others, not in them. */
    private void settle() {
        for (int n = 0; n < 24; n++) {
            x[0] = clamp(x[0], RAD + .3f, WIDE - RAD - .3f);
            y[0] = clamp(y[0], RAD + .3f, LONG - RAD - .3f);
            if (free(x[0], y[0])) break;
            for (int i = 1; i < 16; i++) {
                if (!there[i]) continue;
                float u = x[0] - x[i], w = y[0] - y[i], far = (float) Math.hypot(u, w);
                if (far >= 2 * RAD + .3f) continue;
                if (far < 1) w = far = 1;
                x[0] = x[i] + u / far * (2 * RAD + .5f);
                y[0] = y[i] + w / far * (2 * RAD + .5f);
            }
        }
        bad = !free(x[0], y[0]);
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || phase != REST || sent) return super.onTouchEvent(m);
        float a = m.getX(), b = m.getY(), da = a - fx, db = b - fy;
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                getParent().requestDisallowInterceptTouchEvent(true);
                gone = 0;
                boolean side = a > getWidth() - strip * .95f;
                if (open.to > .5f || side && b < tray + strip) held = 4;
                else if (side) held = 2;
                else if (hand() && Math.hypot(a - sx(x[0]), b - sy(y[0])) < Math.max(26 * d, 2 * RAD * k)) held = 3;
                else held = 1;
                spinning = held == 4 && open.to > .5f;
                if (held == 4) {
                    open.to = 1;
                    if (spinning) spinTo(a, b, true);
                }
            }
            case MotionEvent.ACTION_MOVE -> {
                gone += (float) Math.hypot(da, db);
                if (held == 1 && gone > 6 * d) {
                    // Around the white ball, and finer for a slow finger.
                    float u = fx - sx(x[0]), w = fy - sy(y[0]), far = Math.max((float) Math.hypot(u, w), 1), least = Math.max(far, 110 * d);
                    angle += (u * db - w * da) / far / least * clamp((float) Math.hypot(da, db) / (3 * d), .3f, 1);
                } else if (held == 2) {
                    float was = pull;
                    pull = clamp(pull + db / pullLength(), 0, 1);
                    if ((int) (was * 20) != (int) (pull * 20)) feel(false);
                } else if (held == 3) {
                    x[0] += da / k;
                    y[0] += db / k;
                    settle();
                    balls.roll(0, da / k / RAD, db / k / RAD, 0);
                } else if (held == 4 && spinning) {
                    spinTo(a, b, false);
                }
            }
            case MotionEvent.ACTION_UP -> {
                performClick();
                if (held == 1 && gone <= 6 * d) {
                    float u = (a - ox) / k - x[0], w = (b - oy) / k - y[0];
                    for (int i = 1; i < 16; i++)
                        if (there[i] && Math.hypot(x[i] - x[0] - u, y[i] - y[0] - w) < RAD * 1.4f) {
                            u = x[i] - x[0];
                            w = y[i] - y[0];
                        }
                    if (Math.hypot(u, w) > RAD) angle = (float) Math.atan2(w, u);
                } else if (held == 2 && pull > .035f && !bad) {
                    shoot();
                } else if (held == 4 && spinning && Math.hypot(a - core().width() / 2, b - tray - core().height() / 2) > core().width() * .36f && gone < 6 * d) {
                    open.to = 0;
                }
                if (phase == REST) pull = 0;
                held = 0;
            }
            case MotionEvent.ACTION_CANCEL -> {
                held = 0;
                pull = 0;
            }
            default -> { }
        }
        fx = a;
        fy = b;
        wake();
        return true;
    }

    private void spinTo(float a, float b, boolean first) {
        float r = core().width() * .3f * .62f, u = (a - core().width() / 2) / r, w = -(b - tray - core().height() / 2) / r, l = (float) Math.hypot(u, w);
        if (first && l > 1.6f) return;
        if (l > 1) {
            u /= l;
            w /= l;
        }
        // The middle holds it a little.
        if (l < .09f) u = w = 0;
        sideways = Math.round(u * 100);
        up = Math.round(w * 100);
    }

    private void shoot() {
        long n = Math.round(((angle / (2 * Math.PI)) % 1 + 1) % 1 * 4294967296.0) & 0xffffffffL;
        int power = Math.round(pull * 65535);
        String m = Games.hex((int) (n >> 24), (int) (n >> 16), (int) (n >> 8), (int) n, power >> 8, power, (int) sideways, (int) up);
        if (hand()) {
            int a = Math.round(x[0] * 16), b = Math.round(y[0] * 16);
            m += Games.hex(a >> 8, a, b >> 8, b);
        }
        // Exactly what is sent, so that nothing moves when it is shown.
        angle = (float) (n / 4294967296.0 * 2 * Math.PI);
        back = pull;
        sent = true;
        step = null;
        open.to = 0;
        sideways = up = 0;
        strike();
        out.accept(m);
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override void refused() {
        sent = false;
        rest();
        wake();
    }

    @Override String say() {
        int g = group(), full = 0, striped = 0;
        for (int i = 1; i < 16; i++)
            if (there[i] && i != 8) {
                if (i < 8) full++;
                else striped++;
            }
        return (g == 0 ? "" : g == 1 ? "You have the full balls. " : "You have the striped balls. ") + full + " full and " + striped
            + " striped balls are on the table.";
    }
}
