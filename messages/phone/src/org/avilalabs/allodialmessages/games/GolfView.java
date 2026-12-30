package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * A hole of mini golf, seen from above. Everything is in millimetres on a field of 1,200 by 1,800, which lies on its side when the phone
 * does. `GolfLand` draws what doesn't move, once for each hole.
 */
final class GolfView extends FlickView {
    static final float WIDE = 1200, HIGH = 1800, CUP = 50;
    private static final float BALL = 21;
    private static final int LEAST = 90, MOST = 3300;
    private static final float PULL = 140;

    // -- the hole

    private String which = "";
    float[] edge = {}, tee = {600, 1580}, cup = {600, 300};
    private float[] ball = {600, 1580};
    List<float[]> blocks = List.of(), sand = List.of(), water = List.of(), slopes = List.of(), domes = List.of(), posts = List.of(), pipe = List.of();
    private final ArrayList<String[]> movers = new ArrayList<>();
    private int turn = 128;

    private int hole, strokes, most = 7;
    private int[] pars = {}, mine = {}, theirs = {};
    private boolean by;

    // -- the picture

    Bitmap grass, rough, beach, deep, wood;
    private Bitmap golf, field, before;
    /** What `field` shows, and what is being drawn. */
    private String drawn = "", asked = "";
    private float fade = 1;
    float u, ox, oy;
    boolean lies;

    /** Where the moving parts are, in 128ths of a second. */
    private float clock;
    private float bx, by_, roll, flag = 1, rx, ry;
    private final Spring pop = new Spring(260, 17), in = new Spring(300, 24);
    private String said = "";
    private int saidColor;
    private float ended = -1;
    private int end;
    private final float[] hit = new float[8];

    private boolean aiming;
    private float sx, sy, fx, fy, strong;

    private final Path path = new Path();
    private final RectF r = new RectF();
    private final float[] q = new float[2];

    GolfView(MainActivity on) { super(on); }

    // -- the place

    private float head() { return live && !lying() ? 76 * sp : 0; }

    private void see() {
        lies = lying();
        float top = box.top + head(), h = box.bottom - top, w = box.width();
        if (!live) u = Math.min(w / WIDE, h / HIGH) * 1.02f;
        else u = lies ? Math.min(w / HIGH, h / WIDE) * 1.04f : Math.min(w / WIDE * 1.04f, h / HIGH * 1.02f);
        ox = box.centerX() - (lies ? HIGH : WIDE) / 2 * u;
        oy = top + h / 2 - (lies ? WIDE : HIGH) / 2 * u;
    }

    private float px(float x, float y) { return lies ? ox + (HIGH - y) * u : ox + x * u; }

    private float py(float x, float y) { return lies ? oy + x * u : oy + y * u; }

    /** From here on a canvas is in millimetres. */
    private void field(Canvas c) {
        c.translate(lies ? ox + HIGH * u : ox, oy);
        if (lies) c.rotate(90);
        c.scale(u, u);
    }

    /** A shift on the screen, in the millimetres of the field. */
    private float dx(float x, float y) { return lies ? y : x; }

    private float dy(float x, float y) { return lies ? -x : y; }

    @Override RectF core() {
        lay();
        see();
        float b = HIGH * u / 2 / 1.02f, x = px(WIDE / 2, HIGH / 2), y = py(WIDE / 2, HIGH / 2);
        return new RectF(x - b, y - b, x + b, y + b);
    }

    @Override int[] colors() { return dark ? new int[] {0xff173a2e, 0xff102a22} : new int[] {0xff36704e, 0xff326848}; }

    // -- what is made once

    @Override void fit(float w, float h) {
        grass = Stuff.kept("golf-grass" + dark, () -> lawn(256, dark ? 0xff2f7a5a : 0xff63ab70, .13f));
        rough = Stuff.kept("golf-rough" + dark, () -> lawn(256, dark ? 0xff143229 : 0xff3c7d57, .30f));
        beach = Stuff.kept("golf-sand" + dark, () -> sand(200));
        deep = Stuff.kept("golf-water" + dark, () -> water(256));
        wood = Stuff.wood(420, 420, dark ? 0xff75543a : 0xffc79a66, 11, 2.2f);
        int n = Math.max(10, Math.round(boxWide(w, h) / WIDE * BALL * 2 * 1.9f));
        golf = Stuff.kept("golf-ball" + n, () -> Stuff.round("golf", n, 0xfffaf8f0, .55f, x -> -x * .95f / (float) Math.sqrt(1.04f - x * x)));
    }

    /** It can be laid side by side without a seam. */
    private static float tiled(float x, float y, float n, float f) {
        float a = x / n, b = y / n, p = Stuff.noise(x * f, y * f), s = Stuff.noise((x - n) * f + 900, y * f);
        float t = Stuff.noise(x * f, (y - n) * f + 700), v = Stuff.noise((x - n) * f + 900, (y - n) * f + 700);
        return mix(mix(p, s, a), mix(t, v, a), b);
    }

    private static Bitmap lawn(int n, int color, float strong) {
        int[] px = new int[n * n];
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float blade = tiled(x, y * .45f, n, .9f) - .5f, clump = tiled(x, y, n, .09f) - .5f;
                px[y * n + x] = Stuff.lit(color, blade * strong, clump * strong * .8f, 1, .03f, 1 + strong * (blade * .5f + clump * .35f), 1);
            }
        });
        return Stuff.of(px, n, n);
    }

    private Bitmap sand(int n) {
        int[] px = new int[n * n];
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float corn = tiled(x, y, n, .95f) - .5f, wave = (float) Math.sin((y + 9 * tiled(x, y, n, .03f)) / n * 2 * Math.PI * 14);
                px[y * n + x] = Stuff.lit(dark ? 0xffb39a6c : 0xffecd9a8, corn * .25f, wave * .13f + corn * .2f, 1, .03f, 1 + corn * .10f, 1);
            }
        });
        return Stuff.of(px, n, n);
    }

    private Bitmap water(int n) {
        int[] px = new int[n * n];
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float a = Math.abs(tiled(x, y, n, .055f) - .5f) * 2, b = Math.abs(tiled(y, x, n, .10f) - .5f) * 2;
                float line = (float) Math.pow(1 - Math.min(a, 1), 9) * .55f + (float) Math.pow(1 - Math.min(b, 1), 11) * .35f;
                px[y * n + x] = Stuff.blend(dark ? 0xff1b5563 : 0xff4aa3b4, dark ? 0xff79b9c4 : 0xffe4f7f7, clamp(line, 0, 1) * (dark ? .5f : .75f));
            }
        });
        return Stuff.of(px, n, n);
    }

    // -- the game

    private static float[] floats(String s, float by) {
        if (s.isEmpty()) return new float[0];
        String[] n = s.split("[ ,|]");
        float[] o = new float[n.length];
        for (int i = 0; i < o.length; i++) o[i] = Float.parseFloat(n[i]) * by;
        return o;
    }

    private static List<float[]> all(String s, float by) {
        ArrayList<float[]> to = new ArrayList<>();
        if (!s.isEmpty()) for (String one : s.split(";")) to.add(floats(one, by));
        return to;
    }

    private static int[] ints(String s) {
        float[] a = floats(s, 1);
        int[] o = new int[a.length];
        for (int i = 0; i < o.length; i++) o[i] = (int) a[i];
        return o;
    }

    private void read(JSONObject v) {
        float fine = 1 / 16f;
        by = v.optString("by").equals("me");
        hole = v.optInt("hole");
        strokes = v.optInt("strokes");
        most = v.optInt("most", 7);
        pars = ints(v.optString("pars"));
        mine = ints(v.optString("mine"));
        theirs = ints(v.optString("theirs"));
        which = v.optString("which");
        if (which.isEmpty()) return;
        tee = floats(v.optString("tee"), fine);
        cup = floats(v.optString("cup"), fine);
        ball = floats(v.optString("ball"), fine);
        edge = floats(v.optString("edge"), fine);
        blocks = all(v.optString("blocks"), fine);
        sand = all(v.optString("sand"), fine);
        water = all(v.optString("water"), fine);
        slopes = new ArrayList<>();
        String down = v.optString("slopes");
        if (!down.isEmpty()) for (String one : down.split(";")) {
            float[] a = floats(one, 1);
            for (int i = 2; i < a.length; i++) a[i] *= fine;
            slopes.add(a);
        }
        domes = all(v.optString("domes"), 1);
        posts = all(v.optString("posts"), 1);
        pipe = new ArrayList<>();
        String to = v.optString("pipe");
        if (!to.isEmpty()) for (String one : to.split(" ")) pipe.add(floats(one, 1));
        movers.clear();
        String moves = v.optString("movers");
        if (!moves.isEmpty()) for (String one : moves.split(";")) movers.add(one.split(","));
        turn = Math.max(1, v.optInt("turn", 128));
        bx = ball[0];
        by_ = ball[1];
    }

    @Override void rest() {
        super.rest();
        read(v);
        aiming = false;
        ended = -1;
        flag = 1;
        pop.set(0);
        in.to = turn() ? 1 : 0;
        if (!Look.moves() || !live || getWidth() == 0) in.set(in.to);
    }

    private boolean ready() { return turn() && !sent && phase == REST && !which.isEmpty(); }

    @Override float linger() { return end == Step.Track.IN ? 1.7f : end == Step.Track.MISS ? 1.3f : last() ? 1.5f : .30f; }

    private boolean last() { return strokes + 1 >= most; }

    @Override void launch(Step s) {
        if (s != null) {
            read(s.before);
            if (s.move.length == 6) clock = (s.move[4] & 255) << 8 | s.move[5] & 255;
        }
        end = -1;
        ended = -1;
        aiming = false;
        in.set(0);
        pop.set(0);
        sound(Tones.PUTT, .45f, 1);
        feel(false);
    }

    @Override void happens(int what, int a, int b, float hard) {
        int f = Math.min(track.count - 1, track.events[event - 1][0]);
        float x = track.at(f, 0, 0) / 16f, y = track.at(f, 0, 1) / 16f;
        switch (what) {
            case Step.Track.CUSHION -> {
                sound(Tones.WOOD, .10f + .5f * hard, 1.25f);
                if (hard > .3f) feel(false);
            }
            case Step.Track.CUP -> {
                sound(Tones.BOUNCE, .3f + .6f * hard, 1.5f);
                feel(false);
                for (int i = 0; i < posts.size() && i < hit.length; i++)
                    if (Math.hypot(posts.get(i)[0] - x, posts.get(i)[1] - y) < posts.get(i)[2] + 40) hit[i] = 1;
            }
            case Step.Track.BALL -> {
                sound(Tones.THUMP, .25f + .6f * hard, 1.6f);
                feel(false);
            }
            case Step.Track.TABLE -> sound(Tones.WHOOSH, .2f, .6f);
            case Step.Track.POCKET -> sound(Tones.POCKET, .5f, .9f);
            case Step.Track.IN -> {
                sound(Tones.IN, .8f, 1);
                feel(true);
                end = what;
                ended = 0;
                int n = strokes + 1, par = pars.length > hole ? pars[hole] : 3;
                say(n == 1 ? "Hole in one" : n == par - 2 ? "Two under par" : n == par - 1 ? "One under par" : n == par ? "Par" : n == par + 1 ? "One over par" : n + " strokes", n < par || n == 1 ? 2 : n == par ? 1 : 0);
                if (n == 1) sound(Tones.WIN, .5f, 1.12f);
            }
            case Step.Track.MISS -> {
                sound(Tones.SPLASH, .7f, 1.2f);
                feel(true);
                end = what;
                ended = 0;
                rx = x;
                ry = y;
                say("One stroke more", 0);
            }
            default -> { }
        }
    }

    private void say(String s, int how) {
        said = s;
        saidColor = how;
        pop.set(0);
        pop.to = 1;
    }

    @Override boolean moves(float dt) {
        boolean more = pop.tick(dt) | in.tick(dt);
        if (fade < 1) {
            fade = Math.min(1, fade + dt / .45f);
            more = true;
        } else before = null;
        for (int i = 0; i < hit.length; i++) if (hit[i] > 0) {
            hit[i] = Math.max(0, hit[i] - dt * 4);
            more = true;
        }
        if (phase != FLYING && !movers.isEmpty() && live && !Games.over(e)) {
            clock = (clock + real * 128) % turn;
            more = true;
        }
        if (phase == FLYING) {
            int f = (int) (Math.max(0, time) * 128);
            if (track.at(f, 0, 0) != Step.Track.NOWHERE) {
                float x = track.between(time, 0, 0) / 16, y = track.between(time, 0, 1) / 16;
                if (Math.hypot(x - bx, y - by_) < 120) roll += (float) Math.hypot(x - bx, y - by_) / BALL;
                bx = x;
                by_ = y;
            }
            if (event >= track.events.length && time > track.seconds() && last() && end < 0) {
                end = 99;
                say("That’s " + (most + 1), 0);
            }
        }
        if (ended >= 0) ended += dt;
        float near = (float) Math.hypot(bx - cup[0], by_ - cup[1]), want = near < 260 || end == Step.Track.IN ? 0 : 1;
        if (Math.abs(want - flag) > .01f) {
            flag += (want - flag) * Math.min(1, dt * 9);
            more = true;
        }
        return more || aiming || live && !Games.over(e) && turn() && Look.moves();
    }

    /** Where the moving parts are now. */
    private float now() { return phase == FLYING || phase == AFTER ? clock + Math.min(time, track.seconds()) * 128 : clock; }

    // -- drawing

    /** Draws the hole beside the screen, and then the old one fades into it. */
    private void make(String key) {
        asked = key;
        String now = which;
        GolfLand land = new GolfLand(this);
        MAKERS.execute(() -> {
            Bitmap b = land.draw();
            on.main.post(() -> {
                if (!key.equals(asked)) return;
                boolean other = !drawn.isEmpty() && !drawn.startsWith(now + ",") && live && Look.moves();
                before = other ? field : null;
                fade = other ? 0 : 1;
                field = b;
                drawn = key;
                wake();
            });
        });
    }

    @Override void paint(Canvas c) {
        if (grass == null || golf == null || getWidth() == 0) return;
        lay();
        see();
        String key = which + "," + Math.round(box.width()) + "," + Math.round(box.height()) + "," + lies;
        if (!key.equals(drawn) && edge.length > 0) {
            if (!key.equals(asked)) make(key);
        }
        cut(c);
        p.setShader(null);
        p.setColor(-1);
        if (field == null) {
            r.set(box);
            c.drawBitmap(rough, null, r, p);
        } else c.drawBitmap(field, box.left, box.top, p);
        // What moves is only drawn on its own hole.
        if (key.equals(drawn)) {
            c.save();
            field(c);
            if (end == Step.Track.MISS && ended >= 0) splash(c);
            if (aiming) aim(c);
            for (String[] m : movers) mover(c, m, true);
            ball(c);
            for (String[] m : movers) mover(c, m, false);
            for (int i = 0; i < posts.size(); i++) post(c, posts.get(i), i < hit.length ? hit[i] : 0);
            flag(c);
            c.restore();
        }
        if (before != null && fade < 1) {
            p.setColor(-1);
            p.setAlpha((int) (255 * (1 - smooth(fade))));
            c.drawBitmap(before, box.left, box.top, p);
            p.setAlpha(255);
        }
        if (live && ready() && !aiming && strokes == 0 && mine.length == 0) hint(c, "Pull back and let go", lies ? px(ball[0], ball[1]) + 60 * d : box.centerX(), Math.min(box.bottom, py(ball[0], ball[1]) + 54 * d));
        if (live && pop.at > .01f && phase != REST) {
            float x = end == Step.Track.MISS ? px(rx, ry) : px(bx, by_), y = end == Step.Track.MISS ? py(rx, ry) : py(bx, by_);
            y -= 58 * d;
            if (y < box.top + head() + 30 * d) y += 116 * d;
            badge(c, said, x, y, pop.at * .72f, saidColor == 2 ? dark ? 0xffe3bd5c : 0xffe9bf55 : saidColor == 1 ? FourView.mine(false) : 0xff43464b, saidColor == 2 ? 0xff241d08 : -1);
        }
        c.restore();
        if (live && !which.isEmpty()) card(c);
    }

    private void ball(Canvas c) {
        float x = bx, y = by_, big = 1, seen = 1;
        if (phase == FLYING && track.at((int) (Math.max(0, time) * 128), 0, 0) == Step.Track.NOWHERE) return;
        if (end == Step.Track.IN && ended >= 0) {
            // It rolls over the edge and down.
            float t = clamp(ended / .24f, 0, 1);
            x = mix(x, cup[0], smooth(t));
            y = mix(y, cup[1], smooth(t));
            big = 1 - .28f * smooth(t);
            seen = 1 - smooth((ended - .10f) / .22f) * .75f;
            c.save();
            path.rewind();
            path.addCircle(cup[0], cup[1], CUP - 2 + 40 * (1 - t), Path.Direction.CW);
            c.clipPath(path);
        } else if (Games.over(e) && phase == REST) return;
        else if (end == Step.Track.MISS && ended >= 0) {
            big = 1 - .5f * clamp(ended / .3f, 0, 1);
            seen = 1 - smooth(ended / .3f);
        } else Stuff.shadow(c, x + dx(9, 13), y + dy(9, 13), BALL * 2, BALL * 2, .62f);
        if (seen > .01f) {
            float n = BALL * 1.2f * big;
            c.save();
            if (lies) c.rotate(-90, x, y);
            r.set(x - n, y - n, x + n, y + n);
            p.setColor(-1);
            p.setAlpha((int) (255 * seen));
            c.drawBitmap(golf, null, r, p);
            p.setAlpha(255);
            c.restore();
            // Whose it is.
            boolean me = phase == REST ? by : ours;
            p.setColor(Stuff.clear(me ? 0xff17805f : 0xff2f3033, .92f * seen));
            c.drawCircle(x, y, n * .34f, p);
        }
        if (end == Step.Track.IN && ended >= 0) c.restore();
    }

    private void splash(Canvas c) {
        p.setStyle(Paint.Style.STROKE);
        for (int i = 0; i < 3; i++) {
            float t = ended * 1.3f - i * .16f;
            if (t <= 0 || t >= 1) continue;
            p.setStrokeWidth(7 * (1 - t) + 1);
            p.setColor(Stuff.clear(-1, .8f * (1 - t)));
            c.drawCircle(rx, ry, 18 + 130 * out(t), p);
        }
        p.setStyle(Paint.Style.FILL);
        for (int i = 0; i < 7; i++) {
            float t = ended * 2.1f;
            if (t >= 1) break;
            double a = i * .9 + 1;
            p.setColor(Stuff.clear(0xffe8fbfb, 1 - t));
            c.drawCircle(rx + (float) Math.cos(a) * 90 * t, ry + (float) Math.sin(a) * 90 * t, 8 * (1 - t) + 2, p);
        }
    }

    private void post(Canvas c, float[] s, float shaken) {
        float n = s[2] * (1 + .10f * shaken * (float) Math.sin(shaken * 14));
        Stuff.shadow(c, s[0] + dx(15, 21), s[1] + dy(15, 21), n * 1.55f, n * 1.55f, .75f);
        int red = dark ? 0xff9f3b2d : 0xffc4513f;
        p.setColor(Stuff.shade(red, -.42f));
        c.drawCircle(s[0], s[1], n, p);
        p.setColor(dark ? 0xffd6cfbd : 0xfffaf3e2);
        c.drawCircle(s[0] + dx(-1, -2), s[1] + dy(-1, -2), n * .88f, p);
        p.setColor(-1);
        p.setShader(new RadialGradient(s[0] + dx(-n * .3f, -n * .4f), s[1] + dy(-n * .3f, -n * .4f), n, Stuff.shade(red, .28f), Stuff.shade(red, -.12f), Shader.TileMode.CLAMP));
        c.drawCircle(s[0] + dx(-1, -2), s[1] + dy(-1, -2), n * .62f, p);
        p.setShader(null);
    }

    private void mover(Canvas c, String[] m, boolean shadow) {
        float a = Float.parseFloat(m[1]), b = Float.parseFloat(m[2]), long_, wide;
        double angle = now() / turn * 2 * Math.PI;
        float ox = shadow ? dx(14, 20) : 0, oy = shadow ? dy(14, 20) : 0;
        if (shadow) p.setMaskFilter(new BlurMaskFilter(9, BlurMaskFilter.Blur.NORMAL));
        p.setStrokeCap(Paint.Cap.ROUND);
        if (m[0].equals("turn")) {
            int n = Integer.parseInt(m[3]);
            long_ = Float.parseFloat(m[4]);
            wide = Float.parseFloat(m[5]);
            angle *= Integer.parseInt(m[6]);
            for (int i = 0; i < n; i++) {
                double t = angle + i * 2 * Math.PI / n;
                float x = a + (float) Math.cos(t) * long_, y = b + (float) Math.sin(t) * long_;
                bar(c, a + ox, b + oy, x + ox, y + oy, wide, shadow);
            }
            if (!shadow) {
                p.setColor(dark ? 0xff5e4a1e : 0xff8a6d2b);
                c.drawCircle(a, b, wide * 2.1f, p);
                p.setColor(dark ? 0xffc9a550 : 0xffecc665);
                c.drawCircle(a + dx(-1.5f, -2), b + dy(-1.5f, -2), wide * 1.75f, p);
                p.setColor(0x99ffffff);
                c.drawCircle(a + dx(-wide * .6f, -wide * .8f), b + dy(-wide * .6f, -wide * .8f), wide * .42f, p);
            }
        } else {
            float e = Float.parseFloat(m[3]), g = Float.parseFloat(m[4]), hx = (e - a) / 2, hy = (g - b) / 2, l = (float) Math.hypot(hx, hy);
            long_ = Float.parseFloat(m[5]);
            wide = Float.parseFloat(m[6]);
            float x = a + hx + hx * (float) Math.sin(angle), y = b + hy + hy * (float) Math.sin(angle), nx = hx / l * long_, ny = hy / l * long_;
            if (shadow) {
                // The slot in which it slides.
                p.setMaskFilter(null);
                p.setStrokeWidth(12);
                p.setColor(dark ? 0xff0d2019 : 0xff28533f);
                c.drawLine(a - nx, b - ny, e + nx, g + ny, p);
                p.setMaskFilter(new BlurMaskFilter(9, BlurMaskFilter.Blur.NORMAL));
            }
            bar(c, x - nx + ox, y - ny + oy, x + nx + ox, y + ny + oy, wide, shadow);
        }
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setMaskFilter(null);
    }

    /** A painted bar with stripes. */
    private void bar(Canvas c, float a, float b, float e, float g, float wide, boolean shadow) {
        p.setStrokeWidth(2 * wide);
        if (shadow) {
            p.setColor(dark ? 0xa0000000 : 0x70000000);
            c.drawLine(a, b, e, g, p);
            return;
        }
        p.setColor(dark ? 0xff6a2a20 : 0xff8e3527);
        c.drawLine(a, b, e, g, p);
        p.setStrokeWidth(2 * wide - 5);
        p.setColor(dark ? 0xffd6cfbd : 0xfffaf3e2);
        c.drawLine(a + dx(-1, -1.5f), b + dy(-1, -1.5f), e + dx(-1, -1.5f), g + dy(-1, -1.5f), p);
        float l = (float) Math.hypot(e - a, g - b), nx = (e - a) / l, ny = (g - b) / l;
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setColor(dark ? 0xffa94435 : 0xffc4513f);
        for (float t = l * .06f; t < l - 6; t += 62) c.drawLine(a + nx * t, b + ny * t, a + nx * Math.min(l, t + 31), b + ny * Math.min(l, t + 31), p);
        p.setStrokeWidth(wide * .4f);
        p.setColor(0x55ffffff);
        float hx = dx(-wide * .35f, -wide * .45f), hy = dy(-wide * .35f, -wide * .45f);
        c.drawLine(a + hx, b + hy, e + hx, g + hy, p);
        p.setStrokeCap(Paint.Cap.ROUND);
    }

    private void flag(Canvas c) {
        if (flag < .02f) return;
        // It stands in the cup and leans to us, so that it can be seen from above.
        float x = cup[0], y = cup[1], up = 150 * (1 + (1 - flag) * .5f), tx = x + dx(22, -up), ty = y + dy(22, -up);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(10);
        p.setColor(Stuff.clear(0, .22f * flag));
        c.drawLine(x, y, x + dx(95, 70), y + dy(95, 70), p);
        p.setStrokeWidth(8);
        p.setColor(Stuff.clear(dark ? 0xffcfcabb : 0xfffbf7ea, flag));
        c.drawLine(x, y, tx, ty, p);
        p.setStrokeCap(Paint.Cap.BUTT);
        float wave = Look.moves() && live ? (float) Math.sin(System.nanoTime() / 2.4e8) * 7 : 0;
        path.rewind();
        path.moveTo(tx, ty);
        path.quadTo(tx + dx(52, 6 + wave), ty + dy(52, 6 + wave), tx + dx(104, 26 - wave), ty + dy(104, 26 - wave));
        path.quadTo(tx + dx(46, 34 + wave * .5f), ty + dy(46, 34 + wave * .5f), tx + dx(-7, 54), ty + dy(-7, 54));
        path.close();
        p.setColor(Stuff.clear(dark ? 0xffb14636 : 0xffd2543f, flag));
        c.drawPath(path, p);
    }

    // -- aiming

    /** The angle on the field, and how hard from 0 to 1. */
    private float[] pull() {
        float x = sx - fx, y = sy - fy, l = (float) Math.hypot(x, y);
        double way = Math.atan2(dy(x, y), dx(x, y));
        return new float[] {(float) way, clamp((l / d - 10) / (PULL - 10), 0, 1)};
    }

    /** How far the ball can go this way until it meets a wall. */
    private float wall(float[] a, float ux, float uy) {
        float near = 1e9f;
        for (int i = 0; i + 1 < a.length; i += 2) {
            float x = a[i] - bx, y = a[i + 1] - by_, vx = a[(i + 2) % a.length] - a[i], vy = a[(i + 3) % a.length] - a[i + 1], o = ux * vy - uy * vx;
            if (Math.abs(o) < 1e-6f) continue;
            float t = (x * vy - y * vx) / o, k = (x * uy - y * ux) / o;
            if (t > 0 && k >= 0 && k <= 1) near = Math.min(near, t);
        }
        return near;
    }

    private void aim(Canvas c) {
        float[] a = pull();
        if (a[1] <= 0) return;
        float ux = (float) Math.cos(a[0]), uy = (float) Math.sin(a[0]), l = a[1] * PULL * d / u;
        int hot = Stuff.blend(FourView.mine(false), 0xffc4513f, smooth(a[1] * 1.4f - .4f));
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(5 * d / u);
        p.setColor(Stuff.clear(hot, .9f));
        c.drawLine(bx - ux * BALL * 1.5f, by_ - uy * BALL * 1.5f, bx - ux * (BALL * 1.5f + l), by_ - uy * (BALL * 1.5f + l), p);
        p.setStrokeCap(Paint.Cap.BUTT);
        float far = 120 + 620 * a[1], wall = wall(edge, ux, uy);
        for (float[] b : blocks) wall = Math.min(wall, wall(b, ux, uy));
        for (float t = BALL * 2; t < Math.min(far, wall - BALL); t += 9.5f * d / u) {
            p.setColor(Stuff.clear(0xff0e2a20, .35f * (1 - t / far)));
            c.drawCircle(bx + ux * t + 2, by_ + uy * t + 3, 2.4f * d / u, p);
            p.setColor(Stuff.clear(-1, .95f * (1 - t / far)));
            c.drawCircle(bx + ux * t, by_ + uy * t, 2.2f * d / u, p);
        }
    }

    // -- the card with the strokes

    private void card(Canvas c) {
        boolean wide = lying(), over = Games.over(e);
        float a = wide ? box.right + 12 * d : box.left + 8 * d, b = wide ? getWidth() - 10 * d : box.right - 8 * d, top = box.top + 8 * d, line = 20 * sp, high = 3 * line + 8 * d;
        plate(c, a, top, b, top + high, 14 * d);
        int n = Math.max(1, pars.length);
        float names = Math.min(92 * sp, (b - a) * .30f), sum = 50 * sp, cell = (b - a - names - sum) / n;
        for (int row = 0; row < 3; row++) {
            float y = top + 4 * d + line * (row + .5f);
            font(12.5f * sp, row == 0 ? 500 : 550, color(row == 0 ? R.color.mid : R.color.ink), Paint.Align.LEFT);
            text(c, row == 0 ? "Par" : row == 1 ? "You" : who, a + 13 * d, y, names - 16 * d);
            int[] all = row == 0 ? pars : row == 1 ? mine : theirs;
            int total = 0;
            for (int i = 0; i < n; i++) {
                float x = a + names + cell * (i + .5f);
                boolean mineNow = phase == REST ? by : ours, now = row > 0 && !over && i == hole && (row == 1) == mineNow && all.length == i;
                if (i < all.length) {
                    total += all[i];
                    if (row > 0 && all[i] < pars[i]) {
                        p.setColor(dark ? 0xffe3bd5c : 0xffe9bf55);
                        c.drawCircle(x, y, line * .46f, p);
                    }
                    font(13.5f * sp, row == 0 ? 500 : 650, row > 0 && all[i] < pars[i] ? 0xff241d08 : color(row == 0 ? R.color.mid : R.color.ink), Paint.Align.CENTER);
                    text(c, "" + all[i], x, y);
                } else if (now) {
                    // The hole that is being played.
                    p.setColor(color(R.color.accent));
                    c.drawRoundRect(x - Math.min(cell * .45f, 17 * d), y - line * .45f, x + Math.min(cell * .45f, 17 * d), y + line * .45f, 7 * d, 7 * d, p);
                    font(13.5f * sp, 650, color(R.color.on_accent), Paint.Align.CENTER);
                    text(c, "" + (strokes + (phase == REST ? 0 : 1 + (end == Step.Track.MISS ? 1 : 0))), x, y);
                } else if (row > 0) {
                    p.setColor(Stuff.clear(color(R.color.ink), .14f));
                    c.drawCircle(x, y, 2 * d, p);
                }
            }
            font((row == 0 ? 13.5f : 15) * sp, row == 0 ? 500 : 680, color(row == 0 ? R.color.mid : R.color.ink), Paint.Align.RIGHT);
            text(c, "" + total, b - 13 * d, y);
        }
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!ready()) return super.onTouchEvent(m);
        fx = m.getX();
        fy = m.getY();
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (!lying() && fy < box.top + head()) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                sx = fx;
                sy = fy;
                strong = 0;
                aiming = true;
            }
            case MotionEvent.ACTION_MOVE -> {
                float s = pull()[1];
                if (aiming && (int) (s * 10) != (int) (strong * 10)) feel(false);
                strong = s;
            }
            case MotionEvent.ACTION_UP -> {
                performClick();
                if (aiming) loose();
                aiming = false;
            }
            default -> aiming = false;
        }
        wake();
        return true;
    }

    private void loose() {
        float[] a = pull();
        if (a[1] <= 0) return;
        clock = (int) clock % turn;
        int way = (int) Math.round(a[0] / (2 * Math.PI) * 65536), power = Math.round(LEAST + (MOST - LEAST) * (float) Math.pow(a[1], 1.4));
        send(String.format("%04x%04x%04x", way & 0xffff, power, (int) clock));
    }

    private static String sum(int[] all) {
        int n = 0;
        for (int i : all) n += i;
        return "" + n;
    }

    @Override String say() {
        return "Hole " + (hole + 1) + " of " + Math.max(1, pars.length) + ", par " + (pars.length > hole ? pars[hole] : 3) + ". You have " + sum(mine) + " strokes on " + mine.length + " holes, they have " + sum(theirs) + " on " + theirs.length + ".";
    }
}
