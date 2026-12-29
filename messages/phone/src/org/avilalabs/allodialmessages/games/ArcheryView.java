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
import java.util.Random;
import org.json.JSONObject;

/**
 * Archery in a meadow. Everything is in millimetres from the middle of the target, and seen through one camera that comes closer while
 * somebody aims and flies after the arrow.
 */
final class ArcheryView extends FlickView {
    private static final float FACE = 610, STRAW = 660, GROUND = -1300, LONG = 700, NEAR = 3600;
    private static final int GRASS = 26;
    /** Trees behind the target, from far to near: to the side, how far behind, and how high. */
    private static final int[][] TREES = {{-4300, 60000, 6500}, {-13500, 52000, 7600}, {15500, 47000, 8200}, {9800, 34000, 6400}, {-8600, 27000, 6800},
        {7100, 15000, 5600}, {-6300, 9000, 5200}};
    /** How far the string is drawn, in dp. */
    private static final float PULL = 118;

    /** The rounds, each with its arrows as x, y and points, or -1 for one that went past. */
    private int[][][] mine = {}, theirs = {};
    private int round, wind, shot, other;
    private String stage = "";
    private float far = 30000;
    private float unit;

    private Bitmap sky, trees, tree, straw, grass, bough;
    /** 0 before the archer, and 1 at the target. */
    private float near;
    private final Spring zoom = new Spring(90, 19), back = new Spring(60, 15.5f), string = new Spring(900, 22), pop = new Spring(260, 17);
    private float s, f, eye, mx, my;
    /** While it flies after the arrow, the eye is a little above it. */
    private float chase, lift, aside;
    /** How far the bow has left the picture after a shot. */
    private float gone;

    private boolean held, full;
    private float sx, sy, fx, fy, ax, ay, bx, by, hold, waves;
    /** The arrow in the air, and how each one that sticks still trembles. */
    private float px, py, pz, lx, lz;
    private final float[] shake = new float[6];
    private int[][] flown = new int[3][];
    private boolean flying;
    private int popped = -2;
    private float popX, popY;
    private final Path path = new Path();
    private final RectF r = new RectF();

    ArcheryView(MainActivity on) { super(on); }

    // -- the camera

    /** Works out how much a millimetre is at the target, and where the eye is. */
    private void look() {
        float w = Math.min(box.width(), box.height() * .92f), z = clamp(zoom.at, 0, 1.1f);
        float base = 4.1f * w / far, aim = w * (.17f + 5600 / far) / FACE, end = w * (live ? .36f : .40f) / FACE;
        float a = (float) Math.exp(mix((float) Math.log(base), (float) Math.log(aim), z)), n = clamp(near, 0, 1);
        s = (float) Math.exp(mix((float) Math.log(a), (float) Math.log(end), n));
        float left = far * (float) Math.pow(NEAR / far, n);
        f = s * left;
        eye = far - left;
        mx = box.centerX();
        my = box.top + box.height() * (live ? mix(mix(.40f, .44f, z), .47f, n) : .44f) - up() * s;
    }

    /** The eye is a little higher than the middle of the target. */
    private float up() { return mix(mix(210, 110, clamp(near, 0, 1)), lift, chase); }

    private float depth(float y) { return Math.max(60, y - eye); }

    private float px(float x, float y) { return mx + (x - aside * chase) / depth(y) * f; }

    private float py(float y, float z) { return my - (z - up()) / depth(y) * f; }

    @Override RectF core() {
        lay();
        look();
        float b = s * FACE / .40f / 2, x = px(0, far), y = py(far, 0);
        return new RectF(x - b, y - b * .88f, x + b, y + b * 1.12f);
    }

    @Override int[] colors() { return dark ? new int[] {0xff12262a, 0xff2b4a46, 0xff27462f, 0xff1d3826} : new int[] {0xffa9cbca, 0xffd5d9c4, 0xff8db574, 0xff7ea765}; }

    // -- what is made once

    @Override void fit(float w, float h) {
        float bw = boxWide(w, h);
        int u = Math.round(live ? bw : bw * 2.2f);
        unit = bw;
        sky = Stuff.kept("archery-sky" + u + dark, () -> sky(u, Math.round(u * .55f)));
        trees = Stuff.kept("archery-trees" + u + dark, () -> trees(u, Math.round(u * .11f)));
        int t = Math.round(bw * .42f);
        tree = Stuff.kept("archery-tree" + t + dark, () -> tree(t, Math.round(t * 1.25f), 5));
        bough = Stuff.kept("archery-bough" + t + dark, () -> tree(t, Math.round(t * 1.25f), 11));
        grass = Stuff.kept("archery-grass" + dark, () -> grass(512, 256));
        int q = Math.round((live ? .36f : .40f) * Math.min(bw, live ? h : bw) * 2 * STRAW / FACE);
        straw = Stuff.kept("archery-target" + q + dark, () -> target(q));
    }

    private int haze() { return dark ? 0xff2b4a46 : 0xfff0e6d0; }

    private Bitmap sky(int w, int h) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        int[] px = new int[w * h];
        int top = dark ? 0xff0c1a1d : 0xff9cc3c4, low = haze(), glow = dark ? 0xff4f7a70 : 0xfffff6e0;
        Stuff.rows(h, y -> {
            for (int x = 0; x < w; x++) {
                float v = y / (float) h, u = x / (float) w;
                int c = Stuff.blend(top, low, smooth(v * 1.05f));
                float far = (float) Math.hypot((u - .24f) * 1.6f, (v - .62f) * .9f);
                c = Stuff.blend(c, glow, clamp(1 - far / .75f, 0, 1) * clamp(1 - far / .75f, 0, 1) * (dark ? .4f : .75f));
                // Thin clouds, stretched along the horizon.
                float n = Stuff.noise(u * 5 + 3, v * 16) * .5f + Stuff.noise(u * 13, v * 42 + 7) * .3f + Stuff.noise(u * 34, v * 90) * .2f;
                c = Stuff.blend(c, dark ? 0xff6d918a : -1, clamp((n - .5f) * 2.6f, 0, 1) * (dark ? .13f : .5f) * smooth(v * 2.2f));
                if (dark && Stuff.noise(x * .71f, y * .71f) > .9965f && v < .7f) c = Stuff.blend(c, -1, .6f * (1 - v));
                px[y * w + x] = c | 0xff000000;
            }
        });
        b.setPixels(px, 0, w, 0, 0, w, h);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        // Hills, one behind the other and always clearer.
        for (int i = 0; i < 4; i++) {
            float k = i / 3f;
            Path hill = new Path();
            hill.moveTo(0, h);
            for (int x = 0; x <= w; x += 3) {
                float u = x / (float) w;
                float n = Stuff.noise(u * (2.2f + i * 1.3f) + i * 9.1f, i) + .32f * Stuff.noise(u * (8 + 5 * i) + i * 3, 4 + i) + .06f * Stuff.noise(u * (60 + 40 * i), 9);
                hill.lineTo(x, h * (.70f + .085f * i - (n - .5f) * (.26f - .05f * i)));
            }
            hill.lineTo(w, h);
            hill.close();
            int near = dark ? 0xff14302b : 0xff5e8a72;
            q.setShader(new LinearGradient(0, h * (.55f + .07f * i), 0, h, Stuff.blend(low, near, .20f + .55f * k), Stuff.blend(low, near, .05f + .45f * k), Shader.TileMode.CLAMP));
            c.drawPath(hill, q);
        }
        return b;
    }

    /** Leaves in heaps, lit from the left. */
    private void leaves(Canvas c, Random n, float x, float y, float rx, float ry, int color, int count, float size) {
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        for (int k = 0; k < count; k++) {
            // From the shade at the back to the light in front.
            float t = k / (float) count, a = n.nextFloat() * 6.283f, far = (float) Math.sqrt(n.nextFloat());
            float u = (float) Math.cos(a) * far, v = (float) Math.sin(a) * far;
            float light = clamp(.5f - u * .42f - v * .62f, 0, 1) * t;
            int shade = Stuff.blend(Stuff.shade(color, -.5f), dark ? Stuff.shade(color, .22f) : Stuff.blend(color, 0xffe9e2a0, .42f), light);
            q.setColor(Stuff.shade(shade, (n.nextFloat() - .5f) * .12f));
            float g = size * (.55f + n.nextFloat() * .8f);
            c.drawOval(x + u * rx - g, y + v * ry - g * .8f, x + u * rx + g, y + v * ry + g * .8f, q);
        }
    }

    private Bitmap trees(int w, int h) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Random n = new Random(4);
        // The far ones first, pale, and then those before them.
        for (int row = 0; row < 3; row++)
            for (int i = 0, many = 46 + 26 * row; i < many; i++) {
                float x = (i + n.nextFloat()) / many * w, big = h * (.80f - .20f * row) * (.55f + .30f * n.nextFloat() + .30f * Stuff.noise(i * .23f + row * 7, 2));
                int color = Stuff.blend(dark ? 0xff1a3b33 : 0xff4a7c5a, haze(), (dark ? .20f : .42f) - .13f * row + .06f * n.nextFloat());
                leaves(c, n, x, h - big * .56f, big * (.34f + .14f * n.nextFloat()), big * .50f, color, 150, big * .055f);
            }
        leaves(c, n, w / 2f, h, w / 2f, h * .07f, dark ? 0xff16332b : 0xff416f4e, 900, h * .03f);
        return b;
    }

    private Bitmap tree(int w, int h, int seed) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        Random n = new Random(seed);
        q.setShader(new LinearGradient(w * .45f, 0, w * .56f, 0, dark ? 0xff3b3a33 : 0xff8f7a5e, dark ? 0xff1a1c19 : 0xff54452f, Shader.TileMode.CLAMP));
        Path t = new Path();
        t.moveTo(w * .46f, h);
        t.quadTo(w * .485f, h * .8f, w * .47f, h * .5f);
        t.lineTo(w * .53f, h * .5f);
        t.quadTo(w * .52f, h * .8f, w * .56f, h);
        t.close();
        c.drawPath(t, q);
        int color = dark ? 0xff1f463c : 0xff4c7f57;
        for (int i = 0; i < 9; i++) {
            float a = i * 2.4f + seed, far = i == 8 ? 0 : .25f + .1f * n.nextFloat();
            leaves(c, n, w * (.5f + (float) Math.cos(a) * far * .9f), h * (.38f + (float) Math.sin(a) * far * .75f), w * .23f, h * .17f, color, 210, w * .024f);
        }
        return b;
    }

    /** Short grass that repeats sideways, for the ground. */
    private Bitmap grass(int w, int h) {
        int[] px = new int[w * h];
        Stuff.rows(h, y -> {
            for (int x = 0; x < w; x++) {
                // The two ends meet.
                float t = x / (float) w, a = Stuff.noise(x * .11f, y * .55f), b = Stuff.noise((x + w) * .11f, y * .55f), g = mix(b, a, t);
                float e = Stuff.noise(x * .9f, y * .3f) - .5f;
                float n = (g - .5f) * .8f + e * .9f;
                px[y * w + x] = n > 0 ? Stuff.clear(dark ? 0xff9fd0b4 : 0xfff4f0b8, n * .30f) : Stuff.clear(dark ? 0xff000000 : 0xff24402c, -n * .34f);
            }
        });
        return Stuff.of(px, w, h);
    }

    /** Pressed straw with the paper on it. */
    private Bitmap target(int n) {
        int[] px = new int[n * n];
        float mm = 2 * STRAW / n;
        int[] rings = dark ? new int[] {0xffd9d3c4, 0xff26302d, 0xff2c7a66, 0xffb04a3d, 0xffd9b04c} : new int[] {0xfff7f1e2, 0xff2a3431, 0xff2f8a72, 0xffc4513f, 0xffe9bf55};
        int hay = dark ? 0xff9c8458 : 0xffd9bd82;
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float a = (x + .5f) * mm - STRAW, b = (y + .5f) * mm - STRAW;
                // The butt is a block with round edges.
                float ex = Math.max(0, Math.abs(a) - STRAW + 60), ey = Math.max(0, Math.abs(b) - STRAW + 60), e = (float) Math.hypot(ex, ey), seen = clamp((60 - e) / mm + .5f, 0, 1);
                if (seen <= 0) continue;
                float band = (b + STRAW) % 88 / 88, bulge = (band - .5f) * 2, strand = Stuff.noise(a * .012f + b * .003f, b * .42f) + .5f * Stuff.noise(a * .05f, b * .9f) - .75f;
                float edge = clamp((e - 25) / 35, 0, 1);
                int c = Stuff.lit(hay, a / STRAW * .25f + Math.signum(a) * edge * .8f * (ex > 0 ? 1 : 0), bulge * bulge * bulge * .95f + strand * .7f + Math.signum(b) * edge * .8f * (ey > 0 ? 1 : 0), 1, .10f,
                    .92f + .22f * strand - (Math.abs(bulge) > .93f ? .28f : 0), 1);
                float out = (float) Math.hypot(a, b);
                if (out < FACE + 14) {
                    // The shadow of the paper, then the paper, with the rings printed on it.
                    float under = clamp((FACE + 14 - out) / 14, 0, 1);
                    c = Stuff.blend(c, 0xff000000, .30f * under);
                }
                if (out < FACE) {
                    float ring = out / 61;
                    int k = Math.min(9, (int) ring);
                    int paper = rings[4 - k / 2];
                    float line = Math.min(ring - k, k + 1 - ring) * 61, ink = clamp((1.7f - line) / mm + .5f, 0, 1) * (out > FACE - 6 || out < 5 ? 0 : 1);
                    if (k == 0) ink = Math.max(ink, clamp((1.4f - Math.abs(out - 30.5f)) / mm + .5f, 0, 1));
                    if (out < 9 && (Math.abs(a) < 1.6f || Math.abs(b) < 1.6f)) ink = 1;
                    paper = Stuff.blend(paper, k == 6 || k == 7 ? 0xffe8e2d2 : 0xff1b2320, ink * .75f);
                    float fold = Stuff.noise(a * .006f + 4, b * .005f) - .5f, grain = Stuff.noise(a * .31f, b * .31f) - .5f;
                    paper = Stuff.lit(paper, a / FACE * .10f + fold * .30f, b / FACE * .10f + fold * .22f, 1, .05f, 1 + grain * .035f, 1);
                    c = Stuff.blend(c, paper, clamp((FACE - out) / mm + .5f, 0, 1));
                }
                Stuff.put(px, y * n + x, c >> 16 & 255, c >> 8 & 255, c & 255, seen);
            }
        });
        return Stuff.of(px, n, n);
    }

    // -- the game

    private static int[][][] rounds(String all) {
        if (all.isEmpty()) return new int[0][][];
        String[] r = all.split(";");
        int[][][] out = new int[r.length][][];
        for (int i = 0; i < r.length; i++) {
            String[] a = r[i].split(" ");
            out[i] = new int[a.length][3];
            for (int k = 0; k < a.length; k++) {
                String[] n = a[k].split(",");
                for (int j = 0; j < 3; j++) out[i][k][j] = Integer.parseInt(n[j]);
            }
        }
        return out;
    }

    private void read(JSONObject v) {
        mine = rounds(v.optString("mine"));
        theirs = rounds(v.optString("theirs"));
        stage = v.optString("phase");
        round = Math.min(2, v.optInt("round"));
        wind = v.optInt("wind");
        other = v.optInt("other");
        shot = mine.length > round ? mine[round].length : 0;
        // What is over is looked at as it was. A round that hasn't begun shows an empty target.
        String[] m = v.optString("far").split(" ");
        if (m.length > round && !m[round].isEmpty()) far = Integer.parseInt(m[round]) * 1000f;
    }

    @Override void rest() {
        super.rest();
        read(v);
        held = full = flying = false;
        flown = new int[3][];
        popped = -2;
        pop.set(0);
        zoom.to = 0;
        string.to = 0;
        // At the end everybody looks at the target.
        back.to = live && !Games.over(e) && !stage.equals("wait") && !stage.equals("show") ? 0 : 1;
        back.at = near;
        back.speed = 0;
        if (!Look.moves() || getWidth() == 0 || !live) {
            back.set(back.to);
            near = back.to;
            zoom.set(0);
            string.set(0);
        }
    }

    private boolean ready() { return turn() && !sent && phase == REST && stage.equals("shoot"); }

    /** Drawing the string takes the whole place, so nothing else is to be seen. */
    @Override boolean alone() { return held && full || sent; }

    /** The target alone, cut out of its meadow, looks odd on a large one. */
    @Override boolean covers() { return false; }

    /** What my own arrows did was seen when they were shot, so they aren't uncovered for me again. */
    @Override void go(Step s) {
        if (live && !sent && s.mine && s.before.optString("phase").equals("show")) ended();
        else super.go(s);
    }

    @Override float pace() { return .74f; }

    @Override float linger() { return ours ? 1.25f : 1.5f; }

    @Override void launch(Step s) {
        flying = true;
        if (s == null) {
            string.at = 1;
            string.to = 0;
            sound(Tones.STRING, .8f, 1);
            feel(true);
            changed.run();
            return;
        }
        read(s.before);
        flown = new int[3][];
        near = 1;
        back.set(1);
        zoom.set(0);
    }

    @Override void happens(int what, int a, int b, float hard) {
        int last = Math.min(track.count - 1, track.events[event - 1][0]);
        float x = track.at(last, a, 0), z = track.at(last, a, 2);
        if (what == Step.Track.STICK) {
            sound(Tones.THUNK, .9f, 1);
            feel(true);
            shake[ours ? shot : 3 + a] = 1;
            flown[ours ? 0 : a] = new int[] {(int) x, (int) z, b, track.at(last, a, 3), track.at(last, a, 4)};
        } else {
            sound(Tones.THUMP, .3f, .8f);
            flown[ours ? 0 : a] = new int[] {0, 0, -1, 0, 0};
        }
        popped = what == Step.Track.STICK ? b : -1;
        popX = what == Step.Track.STICK ? x / 4 : 0;
        popY = what == Step.Track.STICK ? z / 4 : 0;
        pop.set(0);
        pop.to = 1;
        if (ours) flying = false;
    }

    @Override boolean moves(float dt) {
        waves += real;
        boolean more = zoom.tick(dt) | string.tick(dt) | pop.tick(dt);
        for (int i = 0; i < 6; i++) if (shake[i] > 0) shake[i] = Math.max(0, shake[i] - dt * 1.5f);
        boolean after = phase == FLYING && ours && flying;
        chase = after ? 1 : Math.max(0, chase - dt / .30f);
        gone = phase == FLYING && ours ? Math.min(1, gone + dt / .28f) : 0;
        if (after) {
            lift = pz + 170 * smooth(py / 6000);
            aside = px;
            zoom.to = 0;
            for (int i = 0; i < 3; i++) zoom.tick(dt);
        }
        if (phase == FLYING) {
            int k = 0;
            if (!ours) while (k < 2 && track.at((int) (Math.max(0, time) * 128), k + 1, 0) != Step.Track.NOWHERE) k++;
            px = track.between(time, k, 0) / 4;
            py = track.between(time, k, 1) * 4;
            pz = track.between(time, k, 2) / 4;
            lx = track.between(time, k, 3) / 16384;
            lz = track.between(time, k, 4) / 16384;
            if (!ours) flying = flown[k] == null;
            else if (near < 1) {
                float left = Math.max(NEAR, far - Math.max(0, py - 2400));
                near = Math.max(near, (float) (Math.log(left / far) / Math.log(NEAR / far)));
            }
            if (event >= track.events.length) flying = false;
        } else if (phase == AFTER) {
            // Without motion nobody went along with the arrow.
            if (!Look.moves()) near = 1;
        } else if (phase == REST) {
            more |= back.tick(dt);
            near = back.at;
        }
        if (held && full) hold += real;
        // The flags wave as long as somebody looks at them.
        return more || held || live && (Look.moves() && turn());
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (sky == null || straw == null || box.isEmpty() && getWidth() == 0) return;
        lay();
        look();
        cut(c);
        p.setShader(null);
        p.setColor(-1);
        scenery(c);
        stand(c);
        p.setColor(-1);
        float x = px(0, far), y = py(far, 0), n = STRAW * s;
        r.set(x - n, y - n, x + n, y + n);
        c.drawBitmap(straw, null, r, p);
        arrows(c);
        if (phase == FLYING && flying && py > eye + 150) arrow(c, px, py, pz, lx, lz, time * 7, ours, 1);
        if (live) {
            flags(c, 1);
            pop(c);
            if (phase == REST && near < .5f || phase == FLYING && ours && near < .9f) bow(c);
            if (held && full) sight(c);
            if (held && full && shot == 0 && round == 0) hint(c, "Move the sight and let go", box.centerX(), box.top + 84 * sp);
            c.restore();
            head(c);
        } else c.restore();
    }

    private void scenery(Canvas c) {
        float w = box.width(), k = Math.max(1, (float) Math.pow(f / (4.1f * Math.min(w, box.height() * .92f)), .8)), sw = w * 1.25f * k, sh = sw * .55f;
        int low = dark ? 0xff0c1a1d : 0xff9cc3c4;
        c.drawColor(low);
        r.set(mx - sw / 2, my - sh * .93f, mx + sw / 2, my + sh * .07f);
        c.drawBitmap(sky, null, r, p);
        // The meadow, from the horizon to our feet.
        int near = dark ? 0xff1d3f33 : 0xff78a063, haze = dark ? 0xff2a4c43 : 0xffb5c796;
        p.setColor(-1);
        p.setShader(new LinearGradient(0, my, 0, Math.max(my + 60, box.bottom), new int[] {haze, Stuff.blend(haze, near, .75f), near, Stuff.shade(near, dark ? -.25f : -.12f)}, new float[] {0, .12f, .45f, 1}, Shader.TileMode.CLAMP));
        c.drawRect(box.left, my, box.right, box.bottom, p);
        p.setShader(null);
        float first = eye + 1400, most = far + 26000;
        // Mown in stripes across the lane.
        for (int i = (int) (first / 5000); i * 5000 < most; i++) {
            if (i % 2 == 0) continue;
            float a = Math.min(box.bottom, py(Math.max(first, i * 5000), GROUND)), b = py((i + 1) * 5000, GROUND);
            p.setColor(Stuff.clear(dark ? 0xff7ab79a : 0xfffdf6c0, dark ? .06f : .15f));
            c.drawRect(box.left, b, box.right, a, p);
        }
        p.setColor(-1);
        // Grass in rows, each as large as it is seen from here.
        for (int i = 0; i < GRASS; i++) {
            double step = Math.pow(1.21, i);
            float y0 = (float) (1500 * step), y1 = (float) (1500 * step * 1.21);
            float a = my + (up() - GROUND) / y0 * f, b = my + (up() - GROUND) / y1 * f;
            if (b > box.bottom || a - b < 1.2f) continue;
            float wide = Math.min(f / y0 * 3400, w * 2.2f), off = (i * 137 % 100) / 100f * wide;
            p.setAlpha((int) (255 * clamp((a - b) / (7 * d), .15f, 1)));
            for (float x = box.left - off; x < box.right; x += wide) {
                r.set(x, b, x + wide + 1, a);
                c.drawBitmap(grass, null, r, p);
            }
        }
        p.setAlpha(255);
        float at = far + 90000, tw = f / depth(at) * 96000, th = tw * .11f, ty = py(at, GROUND);
        r.set(mx - tw / 2, ty - th * .985f, mx + tw / 2, ty + th * .015f);
        c.drawBitmap(trees, null, r, p);
        // White ropes along the lane.
        for (int side = -1; side <= 1; side += 2) {
            float x0 = side * 2300, y0 = eye + 900;
            path.rewind();
            path.moveTo(px(x0 - 26, y0), py(y0, GROUND));
            path.lineTo(px(x0 - 26, far), py(far, GROUND));
            path.lineTo(px(x0 + 26, far) + d * .4f, py(far, GROUND));
            path.lineTo(px(x0 + 26, y0), py(y0, GROUND));
            path.close();
            p.setColor(Stuff.clear(dark ? 0xffcfe0d6 : -1, dark ? .35f : .75f));
            c.drawPath(path, p);
        }
        for (int i = 0; i < TREES.length; i++) {
            float y = far + TREES[i][1], x = TREES[i][0], big = TREES[i][2];
            if (y < eye + 1500) continue;
            float k1 = f / depth(y), bw = big * .8f * k1, bh = big * k1, cx = px(x, y), foot = py(y, GROUND);
            if (cx + bw < box.left || cx - bw > box.right) continue;
            Stuff.shadow(c, cx + bw * .30f, foot, bw * .60f, bw * .07f, dark ? .4f : .26f);
            p.setColor(-1);
            r.set(cx - bw / 2, foot - bh * .99f, cx + bw / 2, foot + bh * .01f);
            c.drawBitmap(i % 3 == 0 ? bough : tree, null, r, p);
        }
        flags(c, 0);
    }

    private void leg(Canvas c, float x0, float z0, float x1, float z1, float y, float wide) {
        float k = f / depth(y);
        p.setStrokeWidth(Math.max(1, wide * k));
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setColor(dark ? 0xff4a3d2e : 0xff8d7350);
        c.drawLine(px(x0, y), py(y, z0), px(x1, y), py(y, z1), p);
        p.setStrokeWidth(Math.max(.6f, wide * .3f * k));
        p.setColor(dark ? 0xff6b5a45 : 0xffc3a679);
        c.drawLine(px(x0 - wide * .28f, y), py(y, z0), px(x1 - wide * .28f, y), py(y, z1), p);
    }

    private void stand(Canvas c) {
        Stuff.shadow(c, px(260, far), py(far, GROUND) + 10 * s, 1150 * s, 150 * s, dark ? .6f : .5f);
        leg(c, 60, 700, 180, GROUND + 120, far + 700, 70);
        leg(c, -430, 760, -640, GROUND, far, 78);
        leg(c, 430, 760, 640, GROUND, far, 78);
        leg(c, -700, -700, 700, -700, far, 64);
        Stuff.shadow(c, px(40, far), py(far, -60), (STRAW + 70) * s * 1.1f, (STRAW + 90) * s * 1.1f, .34f);
    }

    /** Two pennants beside the target, and one closer to us, that show the wind. */
    private void flags(Canvas c, int front) {
        float strong = Math.min(1, Math.abs(wind) / 50f), way = wind < 0 ? -1 : 1;
        for (int i = 0; i < 3; i++) {
            float y = i == 2 ? Math.min(far * .42f, 16000) : far + 200, x = i == 0 ? -1500 : i == 1 ? 1500 : 1650;
            if ((i == 2) != (front == 1) || y < eye + 700) continue;
            float k = f / depth(y), top = 1500, a = px(x, y), b = py(y, GROUND), t = py(y, top);
            if (a < box.left - 900 * k || a > box.right + 900 * k) continue;
            Stuff.shadow(c, a + 60 * k, b, 160 * k, 30 * k, .4f);
            p.setStrokeWidth(Math.max(1.2f, 34 * k));
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setColor(dark ? 0xffa9a395 : 0xfff3ecdd);
            c.drawLine(a, b, a, t, p);
            p.setStrokeWidth(Math.max(.6f, 11 * k));
            p.setColor(dark ? 0xff5e5a50 : 0xffb3a88f);
            c.drawLine(a + 9 * k, b, a + 9 * k, t, p);
            p.setStrokeCap(Paint.Cap.BUTT);
            // Without wind the cloth hangs down.
            float hang = 1 - (float) Math.pow(strong, .55);
            int n = 12;
            path.rewind();
            for (int e = 0; e < 2; e++)
                for (int j = 0; j <= n; j++) {
                    float u = (e == 0 ? j : n - j) / (float) n, l = 720 * u, wave = (float) Math.sin(waves * (3 + 7 * strong) - u * (5 + i)) * u * (28 + 46 * strong);
                    float fx = l * (1 - hang * .86f) * way + wave * .3f, fz = top - 40 - l * hang * .9f + wave - (e == 0 ? 0 : 300 * (1 - u) * (1 - hang * .35f));
                    float qx = a + fx * k, qy = py(y, 0) - fz * k;
                    if (e == 0 && j == 0) path.moveTo(qx, qy);
                    else path.lineTo(qx, qy);
                }
            path.close();
            p.setColor(i == 2 ? dark ? 0xff3f9a80 : 0xff1c7a64 : dark ? 0xffb04a3d : 0xffc4513f);
            c.drawPath(path, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(Math.max(.5f, 8 * k));
            p.setColor(0x33000000);
            c.drawPath(path, p);
            p.setStyle(Paint.Style.FILL);
        }
    }

    /** All that stick in the target now. */
    private void arrows(Canvas c) {
        int show = Games.over(e) && phase == REST ? 2 : live || phase != REST ? round : shot == 0 && other == 0 && round > 0 ? round - 1 : round;
        if (theirs.length > show && show != round || Games.over(e) && phase == REST) for (int i = 0; i < theirs[show].length; i++) stuck(c, theirs[show][i], 3 + i, false);
        if (mine.length > show) for (int i = 0; i < mine[show].length; i++) stuck(c, mine[show][i], i, true);
        for (int i = 0; i < 3; i++) if (flown[i] != null && phase != REST) stuck(c, flown[i], ours ? shot : 3 + i, ours);
    }

    private void stuck(Canvas c, int[] a, int i, boolean own) {
        if (a[2] < 0) return;
        float q = shake[i % 6], wag = q * q * .035f * (float) Math.sin(q * 95);
        // Each one stands a little differently, always the same way.
        float u = ((a[0] * 31 + a[1] * 17) % 13) / 13f * .02f, w = -.075f - ((a[0] * 7 + a[1] * 29) % 11) / 11f * .03f;
        arrow(c, a[0] / 4f, far, a[1] / 4f, u + wag, w + wag * .6f, i * 1.3f, own, 0);
    }

    /** From its tip, or from a little behind it if it sticks, back to the nock. */
    private void arrow(Canvas c, float x, float y, float z, float u, float w, float turn, boolean own, float free) {
        float back = y - LONG, x1 = x - u * LONG, z1 = z - w * LONG;
        if (back < eye + 90) back = Math.max(eye + 90, y - LONG);
        if (y <= back) return;
        float ax = px(x, y), ay = py(y, z), bx = px(x1, back), by = py(back, z1), k0 = f / depth(y), k1 = f / depth(back);
        if (free == 0) {
            // Its shadow on the paper, away from the light, and the hole.
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeWidth(Math.max(1, 13 * k0));
            p.setColor(0x42000000);
            c.drawLine(ax, ay, ax + 105 * k0, ay + 135 * k0, p);
            p.setColor(0x66000000);
            c.drawCircle(ax, ay, 9 * k0, p);
        }
        int wood = dark ? 0xffcdb184 : 0xffe5cb9a;
        path.rewind();
        float dx = bx - ax, dy = by - ay, l = Math.max(.01f, (float) Math.hypot(dx, dy)), nx = -dy / l, ny = dx / l, r0 = Math.max(.5f, 5.2f * k0), r1 = Math.max(.6f, 5.2f * k1);
        path.moveTo(ax + nx * r0, ay + ny * r0);
        path.lineTo(bx + nx * r1, by + ny * r1);
        path.lineTo(bx - nx * r1, by - ny * r1);
        path.lineTo(ax - nx * r0, ay - ny * r0);
        path.close();
        p.setColor(Stuff.shade(wood, -.28f));
        c.drawPath(path, p);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(Math.max(.6f, r1 * .8f));
        p.setColor(Stuff.shade(wood, .25f));
        c.drawLine(ax - r0 * .3f, ay - r0 * .3f, bx - r1 * .3f, by - r1 * .3f, p);
        // Three feathers around the shaft.
        int feather = own ? FourView.mine(dark) : dark ? 0xffe9e4d9 : 0xff43464b;
        float at = Math.max(back, y - LONG + 30), to = Math.max(back, y - LONG + 170);
        if (to > at) for (int i = 0; i < 3; i++) {
            float a = turn + i * 2.094f, ca = (float) Math.cos(a) * 27, sa = (float) Math.sin(a) * 27;
            float t0 = (y - at) / LONG, t1 = (y - to) / LONG, xa = mix(x, x1, t0), za = mix(z, z1, t0), xb = mix(x, x1, t1), zb = mix(z, z1, t1);
            path.rewind();
            path.moveTo(px(xb, to), py(to, zb));
            path.lineTo(px(xb + ca * .8f, mix(to, at, .45f)), py(mix(to, at, .45f), zb + sa * .8f));
            path.lineTo(px(xa + ca, at), py(at, za + sa));
            path.lineTo(px(xa, at), py(at, za));
            path.close();
            p.setColor(i == 0 ? dark ? 0xffe3c878 : 0xffe3c878 : Stuff.shade(feather, sa > 0 ? .16f : -.14f));
            c.drawPath(path, p);
        }
        p.setColor(Stuff.shade(feather, -.3f));
        c.drawCircle(bx, by, r1 * 1.25f, p);
        p.setColor(Stuff.shade(feather, .35f));
        c.drawCircle(bx - r1 * .3f, by - r1 * .35f, r1 * .5f, p);
        p.setStrokeCap(Paint.Cap.BUTT);
    }

    /** What the last arrow was worth. */
    private void pop(Canvas c) {
        if (popped == -2 || phase == REST || pop.at <= .01f) return;
        String t = popped == -1 ? "Past it" : popped == 0 ? "Straw" : "" + popped;
        int back = popped >= 9 ? dark ? 0xffe3bd5c : 0xffe9bf55 : popped >= 7 ? 0xffc4513f : popped >= 5 ? FourView.mine(false) : 0xff2a3431;
        badge(c, t, px(popX, far) + 34 * d, py(far, popY) - 40 * d, pop.at, back, popped >= 9 ? 0xff241d08 : -1);
    }

    // -- the bow

    private float grip() { return box.bottom - Math.min(box.height() * .30f, 215 * d); }

    /** It lies before us, so that the string can be pulled down. */
    private void bow(Canvas c) {
        boolean able = ready() || sent && phase != AFTER;
        float seen = able ? 1 : .0f;
        seen *= 1 - smooth(phase == FLYING ? gone : near * 3.2f);
        if (seen <= 0 || !stage.equals("shoot")) return;
        float z = clamp(zoom.at, 0, 1), w = Math.min(box.width(), 420 * d), q = clamp(string.at, -.12f, 1.05f), pull = q * PULL * d;
        float x = box.centerX(), y = grip() + z * 70 * d + smooth(gone) * 240 * d;
        c.save();
        c.translate(x, y);
        if (held) c.rotate(clamp((fx - sx) / (9 * d), -7, 7) * (1 - z), 0, pull);
        float tipX = w * (.43f - .045f * q), tipY = 46 * d + 34 * d * q, rest = 62 * d + pull;
        // The shadow on the grass.
        c.save();
        c.translate(10 * d, 20 * d);
        p.setAlpha(255);
        limbs(c, w, tipX, tipY, 0x2b000000, 0x2b000000, 0, 1.15f);
        c.restore();
        // The string, and the arrow on it.
        p.setStrokeCap(Paint.Cap.ROUND);
        float hum = !held && string.speed != 0 ? string.at * 10 * d : 0, ny = held || q > .02f ? rest : tipY + 12 * d + hum;
        for (int i = 0; i < 2; i++) {
            p.setStrokeWidth(i == 0 ? 2.6f * d : 1.2f * d);
            p.setColor(i == 0 ? 0x55000000 : dark ? 0xffd8d2c4 : 0xfffbf6ea);
            float o = i == 0 ? 1.2f * d : 0;
            c.drawLine(-tipX + o, tipY + o, o, ny + o, p);
            c.drawLine(tipX + o, tipY + o, o, ny + o, p);
        }
        if (phase == REST) nocked(c, ny);
        limbs(c, w, tipX, tipY, dark ? 0xff3a2a1c : 0xff6d4c2e, dark ? 0xff9c7a4e : 0xffd9b27a, dark ? 0xffcdb184 : 0xfff3dcae, 1);
        riser(c, w);
        c.restore();
        if (!held && phase == REST && shot == 0 && round == 0) hint(c, "Pull the string down", x, y + rest + 30 * d);
    }

    /** Both limbs, from the handle to the tips that curve forward. */
    private void limbs(Canvas c, float w, float tipX, float tipY, int edge, int wood, int light, float fat) {
        for (int side = -1; side <= 1; side += 2) {
            float x0 = w * .085f, x1 = w * .22f, x2 = tipX - w * .035f, y0 = -2 * d, y1 = -15 * d, y2 = tipY + 10 * d, xe = tipX + w * .022f, ye = tipY - 13 * d;
            for (int pass = 0; pass < (light == 0 ? 1 : 3); pass++) {
                float half = pass == 0 ? 1 : pass == 1 ? .72f : .16f, off = pass == 2 ? -.34f : pass == 1 ? -.08f : 0;
                path.rewind();
                int n = 22;
                for (int e = 0; e < 2; e++)
                    for (int i = 0; i <= n; i++) {
                        float t = (e == 0 ? i : n - i) / (float) n, u = 1 - t;
                        // A bend with two handles, and the little curve at its end.
                        float bx = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * xe, by = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ye;
                        float dx = 3 * u * u * (x1 - x0) + 6 * u * t * (x2 - x1) + 3 * t * t * (xe - x2), dy = 3 * u * u * (y1 - y0) + 6 * u * t * (y2 - y1) + 3 * t * t * (ye - y2), l = (float) Math.hypot(dx, dy);
                        float thick = mix(8.6f, 3.1f, t) * d * fat, o = thick * (off + (e == 0 ? -half : half));
                        float ox = bx - dy / l * o, oy = by + dx / l * o;
                        if (e == 0 && i == 0) path.moveTo(ox * side, oy);
                        else path.lineTo(ox * side, oy);
                    }
                path.close();
                p.setColor(pass == 0 ? edge : pass == 1 ? wood : light);
                c.drawPath(path, p);
            }
        }
    }

    private void riser(Canvas c, float w) {
        float h = w * .115f;
        path.rewind();
        path.moveTo(-h, -9 * d);
        path.cubicTo(-h * .6f, -17 * d, -h * .35f, -10 * d, -h * .16f, -9 * d);
        path.lineTo(h * .16f, -9 * d);
        path.cubicTo(h * .35f, -10 * d, h * .6f, -17 * d, h, -9 * d);
        path.cubicTo(h * 1.05f, 2 * d, h * .9f, 9 * d, h * .7f, 9 * d);
        path.cubicTo(h * .4f, 9 * d, h * .4f, 17 * d, 0, 17 * d);
        path.cubicTo(-h * .4f, 17 * d, -h * .4f, 9 * d, -h * .7f, 9 * d);
        path.cubicTo(-h * .9f, 9 * d, -h * 1.05f, 2 * d, -h, -9 * d);
        path.close();
        int green = dark ? 0xff2f8a72 : 0xff17705c;
        p.setColor(-1);
        p.setShader(new LinearGradient(0, -16 * d, 0, 17 * d, new int[] {Stuff.shade(green, .30f), green, Stuff.shade(green, -.45f)}, new float[] {0, .4f, 1}, Shader.TileMode.CLAMP));
        c.drawPath(path, p);
        p.setShader(null);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(d);
        p.setColor(0x40ffffff);
        c.drawPath(path, p);
        p.setStyle(Paint.Style.FILL);
        for (int i = -2; i <= 2; i++) {
            p.setColor(0x38000000);
            c.drawRect(i * h * .13f - d * .7f, 2 * d, i * h * .13f + d * .7f, 15 * d, p);
        }
        for (int side = -1; side <= 1; side += 2) {
            p.setColor(0xff8a7a50);
            c.drawCircle(side * h * .74f, -2 * d, 2.8f * d, p);
            p.setColor(0xffefdfae);
            c.drawCircle(side * h * .74f - .6f * d, -2.7f * d, 1.3f * d, p);
        }
    }

    /** The arrow on the string points away from us, so it gets thinner towards its tip. */
    private void nocked(Canvas c, float from) {
        float to = from - 236 * d, r0 = 3.3f * d, r1 = 1.7f * d;
        p.setColor(0x33000000);
        path.rewind();
        path.moveTo(9 * d - r0, from + 8 * d);
        path.lineTo(7 * d - r1, to + 14 * d);
        path.lineTo(7 * d + r1, to + 14 * d);
        path.lineTo(9 * d + r0, from + 8 * d);
        path.close();
        c.drawPath(path, p);
        path.rewind();
        path.moveTo(-r0, from);
        path.lineTo(-r1, to);
        path.lineTo(r1, to);
        path.lineTo(r0, from);
        path.close();
        int wood = dark ? 0xffcdb184 : 0xffe5cb9a;
        p.setColor(-1);
        p.setShader(new LinearGradient(-r0, 0, r0, 0, new int[] {Stuff.shade(wood, .2f), wood, Stuff.shade(wood, -.4f)}, null, Shader.TileMode.CLAMP));
        c.drawPath(path, p);
        p.setShader(null);
        path.rewind();
        path.moveTo(0, to - 17 * d);
        path.quadTo(r1 * 2.2f, to - 4 * d, r1 * 1.1f, to + 3 * d);
        path.lineTo(-r1 * 1.1f, to + 3 * d);
        path.quadTo(-r1 * 2.2f, to - 4 * d, 0, to - 17 * d);
        p.setColor(dark ? 0xffa7aeac : 0xff8c9795);
        c.drawPath(path, p);
        p.setColor(0x73ffffff);
        c.drawRect(-r1 * .6f, to - 10 * d, -r1 * .1f, to + 2 * d, p);
        int feather = FourView.mine(dark);
        for (int side = -1; side <= 1; side += 2) {
            path.rewind();
            path.moveTo(side * r0 * .7f, from - 48 * d);
            path.cubicTo(side * 8 * d, from - 40 * d, side * 12 * d, from - 26 * d, side * 12 * d, from - 9 * d);
            path.lineTo(side * r0, from - 6 * d);
            path.close();
            p.setColor(Stuff.shade(feather, side < 0 ? .14f : -.16f));
            c.drawPath(path, p);
            p.setStrokeWidth(d * .7f);
            p.setColor(0x2effffff);
            for (int i = 0; i < 6; i++) c.drawLine(side * r0, from - (40 - i * 5.5f) * d, side * (5 + i * 1.4f) * d, from - (36 - i * 5.5f) * d, p);
        }
        path.rewind();
        path.moveTo(-1.5f * d, from - 50 * d);
        path.lineTo(1.5f * d, from - 50 * d);
        path.lineTo(2 * d, from - 8 * d);
        path.lineTo(-2 * d, from - 8 * d);
        path.close();
        p.setColor(0xffe3c878);
        c.drawPath(path, p);
        p.setColor(Stuff.shade(feather, -.35f));
        c.drawRoundRect(-r0 * 1.2f, from - 6 * d, r0 * 1.2f, from + 4 * d, r0, r0, p);
    }

    /** Where the arrow would go without wind. */
    private void sight(Canvas c) {
        float x = px(ax, far), y = py(far, ay), tired = clamp((hold - 1.4f) / 6, 0, 1), a = (15 + 7 * tired) * d, seen = smooth(hold / .18f);
        for (int i = 0; i < 2; i++) {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth((i == 0 ? 4.6f : 2.2f) * d);
            p.setColor(Stuff.clear(i == 0 ? 0 : Stuff.blend(-1, 0xffffb3a0, tired), seen * (i == 0 ? .38f : 1)));
            c.drawCircle(x, y, a, p);
            for (int k = 0; k < 4; k++) {
                float u = (float) Math.cos(k * Math.PI / 2), w = (float) Math.sin(k * Math.PI / 2);
                c.drawLine(x + u * (a - 4 * d), y + w * (a - 4 * d), x + u * (a + 6 * d), y + w * (a + 6 * d), p);
            }
            p.setStyle(Paint.Style.FILL);
            c.drawCircle(x, y, (i == 0 ? 3.4f : 2.1f) * d, p);
        }
    }

    // -- the wind and the score

    private void head(Canvas c) {
        float a = box.left + 8 * d, b = box.right - 8 * d, line = 25 * sp, top = box.top + 8 * d;
        boolean wide = lying();
        // Beside the scene there is room above the words.
        if (wide) {
            a = box.right + 12 * d;
            b = getWidth() - 10 * d;
        }
        boolean hidden = held && full || phase == FLYING && ours;
        if (!hidden || wide) {
            plate(c, a, top, b, top + 2 * line + 8 * d, 14 * d);
            font(13 * sp, 550, color(R.color.ink), Paint.Align.LEFT);
            float names = Math.min(80 * sp, (b - a) * .26f), sum = 40 * sp, cell = (b - a - names - sum - 10 * d) / 9;
            boolean over = Games.over(e);
            for (int who = 0; who < 2; who++) {
                float y = top + 4 * d + line * (who + .5f);
                int[][][] all = who == 0 ? mine : theirs;
                font(13 * sp, 550, color(R.color.ink), Paint.Align.LEFT);
                text(c, who == 0 ? "You" : this.who, a + 11 * d, y, names - 14 * d);
                int total = 0;
                for (int i = 0; i < 9; i++) {
                    float x = a + names + cell * (i + .5f) + (i / 3 - 1) * 3 * d;
                    int[] one = all.length > i / 3 && all[i / 3].length > i % 3 ? all[i / 3][i % 3] : null;
                    int n = one == null ? -9 : one[2];
                    if (phase != REST && i / 3 == round && (who == 0) == ours && n == -9 && flown[ours ? 0 : i % 3] != null && (!ours || i % 3 == shot)) n = flown[ours ? 0 : i % 3][2];
                    if (n != -9) total += Math.max(0, n);
                    boolean covered = who == 1 && n == -9 && i / 3 == round && !over && i % 3 < other;
                    cell(c, x, y, Math.min(cell * .46f, line * .43f), n, covered);
                }
                font(15 * sp, 650, color(R.color.ink), Paint.Align.RIGHT);
                text(c, "" + total, b - 11 * d, y);
            }
        }
        if (!stage.equals("shoot") || Games.over(e) || !ours && phase != REST) return;
        // How far it is, and the wind as an arrow that is as long as it is strong.
        float y = hidden || wide ? top + 17 * sp : top + 2 * line + 8 * d + 8 * d + 17 * sp, x = box.centerX(), strong = Math.abs(wind) / 50f;
        String dist = Math.round(far / 1000) + " m", blow = wind == 0 ? "No wind" : Math.abs(wind) / 10 + "." + Math.abs(wind) % 10;
        font(15 * sp, 600, color(R.color.ink), Paint.Align.LEFT);
        float dw = p.measureText(dist), bw = p.measureText(blow), al = wind == 0 ? 0 : (20 + 34 * strong) * d, whole = dw + bw + al + 58 * d;
        x = wide ? box.left + 10 * d : x - whole / 2;
        plate(c, x, y - 17 * sp, x + whole, y + 17 * sp, 17 * sp);
        p.setColor(color(R.color.ink));
        text(c, dist, x + 14 * d, y);
        p.setColor(Stuff.clear(color(R.color.ink), .18f));
        c.drawRect(x + 24 * d + dw, y - 8 * sp, x + 25 * d + dw, y + 8 * sp, p);
        p.setColor(color(R.color.accent));
        float from = x + 36 * d + dw;
        if (wind != 0) {
            float l = wind < 0 ? from : from + al, tail = wind < 0 ? from + al : from, side = wind < 0 ? 1 : -1;
            p.setStrokeWidth(3 * d);
            p.setStrokeCap(Paint.Cap.ROUND);
            c.drawLine(tail, y, l + side * 2 * d, y, p);
            c.drawLine(l, y, l + side * 7 * d, y - 6 * d, p);
            c.drawLine(l, y, l + side * 7 * d, y + 6 * d, p);
            p.setStrokeCap(Paint.Cap.BUTT);
            from += al + 8 * d;
        }
        p.setColor(color(R.color.ink));
        text(c, blow, from, y);
    }

    private void cell(Canvas c, float x, float y, float r, int n, boolean covered) {
        if (n == -9) {
            p.setColor(Stuff.clear(color(R.color.ink), covered ? .45f : .10f));
            c.drawCircle(x, y, covered ? r * .36f : r * .30f, p);
            return;
        }
        int back = n >= 9 ? 0xffe9bf55 : n >= 7 ? 0xffc4513f : n >= 5 ? 0xff2f8a72 : n >= 3 ? dark ? 0xff58655f : 0xff2a3431 : n >= 1 ? 0xfff7f1e2 : 0;
        p.setColor(back);
        if (back != 0) c.drawCircle(x, y, r, p);
        if (n == 1 || n == 2) {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(d);
            p.setColor(0x33000000);
            c.drawCircle(x, y, r, p);
        }
        font(Math.min(12.5f * sp, r * 1.25f), 650, n >= 9 || n == 1 || n == 2 ? 0xff1d1d18 : n <= 0 ? color(R.color.dim) : -1, Paint.Align.CENTER);
        text(c, n <= 0 ? "0" : "" + n, x, y);
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!ready()) return super.onTouchEvent(m);
        float x = m.getX(), y = m.getY();
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (y < box.top + box.height() * .30f) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                held = true;
                full = false;
                sx = fx = x;
                sy = fy = y;
                hold = 0;
                string.to = string.at = 0;
                feel(false);
            }
            case MotionEvent.ACTION_MOVE -> {
                if (!held) return true;
                fx = x;
                fy = y;
                if (!full) {
                    // Less room under the finger, less to pull.
                    float way = Math.min(PULL * d, Math.max(48 * d, (getHeight() - sy) * .8f)), q = clamp((y - sy) / way, 0, 1);
                    if ((int) (q * 8) != (int) (string.at * 8)) feel(false);
                    string.set(q);
                    if (q >= 1) draw();
                }
            }
            case MotionEvent.ACTION_UP -> {
                performClick();
                if (held && full) loose();
                else string.to = 0;
                held = full = false;
                changed.run();
            }
            default -> {
                held = full = false;
                string.to = 0;
                zoom.to = 0;
                changed.run();
            }
        }
        wake();
        return true;
    }

    /** The string is at the cheek, and the sight is somewhere beside the middle. */
    private void draw() {
        full = true;
        hold = 0;
        sx = fx;
        sy = fy;
        float a = (round * 3 + shot) * 2.4f + .7f;
        bx = (float) Math.cos(a) * FACE * .62f;
        by = (float) Math.sin(a) * FACE * .50f;
        zoom.to = 1;
        sway();
        sound(Tones.WOOD, .16f, .6f);
        feel(true);
        changed.run();
    }

    /** The hand is never quite still, and less so the longer it holds the string. */
    private void sway() {
        float t = hold, tired = Math.max(0, t - 1.4f), much = (1.0f + .62f * (float) Math.pow(tired, 1.25f)) * far / 1000 * smooth(t / .4f);
        float u = (float) (Math.sin(t * 2.9 + shot) + .55 * Math.sin(t * 5.3 + 1.7) + .22 * Math.sin(t * 13.1)) * much;
        float w = (float) (Math.cos(t * 2.3 + 2 * shot) * .9 + .5 * Math.sin(t * 6.1 + .6) + .2 * Math.cos(t * 14.7)) * much;
        float gain = .62f / Math.max(1e-6f, s);
        ax = clamp(bx + (fx - sx) * gain + u, -6000, 6000);
        ay = clamp(by - (fy - sy) * gain + w, -1200, 6000);
    }

    private void loose() {
        int x = Math.round(ax * 4), z = Math.round(ay * 4);
        send(Games.hex(x >> 8, x, z >> 8, z));
    }

    @Override String say() {
        int a = 0, b = 0;
        for (int[][] r : mine) for (int[] n : r) a += Math.max(0, n[2]);
        for (int[][] r : theirs) for (int[] n : r) b += Math.max(0, n[2]);
        return "Round " + (round + 1) + " of 3 at " + Math.round(far / 1000) + " meters. You have " + a + " points, they have " + b + ".";
    }
}
