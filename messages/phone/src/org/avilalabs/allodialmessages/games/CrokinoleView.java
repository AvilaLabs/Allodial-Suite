package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;
import org.json.JSONObject;

/** A round board of polished wood, seen from above, with our quarter below. Everything is in millimetres from its middle. */
final class CrokinoleView extends FlickView {
    private static final float DISC = 20, EDGE = 330, LINE = 305, RAIL = 380, HOLE = 22.5f;
    private static final int EACH = 8, MOST = 3400, LEAST = 260;
    /** How far a disc may lie to the side on the line, and how far a pull goes in dp. */
    private static final double ASIDE = 7500 / 65536.0 * 2 * Math.PI;
    private static final float PULL = 126;

    private int side, points, theirPoints;
    private int[] holes = {0, 0}, left = {EACH, EACH};
    private boolean by;
    /** x, y and points of every disc on the board, or nothing. Ours are turned to us. */
    private float[][] discs = new float[2 * EACH][];
    /** How long ago a disc was taken off, and where it was: 1 taken off, 2 in the hole, 3 over the edge. */
    private String note = "";
    private final float[][] gone = new float[2 * EACH][];

    private Bitmap board, cloth;
    private final Bitmap[] disc = new Bitmap[2];
    private float u, cx, cy;
    private final Spring up = new Spring(300, 24), pop = new Spring(260, 17);
    private int popped;
    private float popX, popY;

    private double place;
    private boolean sliding, aiming;
    private float sx, sy, fx, fy;
    private float strong;

    private final Path path = new Path();
    private final RectF r = new RectF();

    CrokinoleView(MainActivity on) { super(on); }

    // -- the place

    private float head() { return live && !lying() ? 72 * sp : 0; }

    private void see() {
        float top = box.top + head(), h = box.bottom - top;
        u = Math.min(box.width() * (live ? .975f : .99f), h * .97f) / 2 / RAIL;
        cx = box.centerX();
        // There has to be room to pull below it.
        cy = live && !lying() ? top + Math.max(RAIL * u + 6 * d, h * .42f) : top + h / 2;
    }

    private float px(float x) { return cx + x * u; }

    private float py(float y) { return cy - y * u; }

    @Override RectF core() {
        lay();
        see();
        float b = RAIL * u / .99f;
        return new RectF(cx - b, cy - b, cx + b, cy + b);
    }

    @Override int[] colors() { return dark ? new int[] {0xff17382f, 0xff132f27} : new int[] {0xff1f6b57, 0xff1b5f4d}; }

    // -- what is made once

    @Override void fit(float w, float h) {
        float bw = boxWide(w, h), wide = live ? Math.min(bw * .975f, h * .97f) : bw * .99f;
        int n = Math.round(Math.min(1100, wide)), m = Math.max(12, Math.round(wide / 2 / RAIL * DISC * 2 * 1.25f));
        board = Stuff.kept("crokinole-board" + n + dark, () -> board(n));
        cloth = Stuff.cloth(Math.round(bw), Math.round(live ? Math.min(h, bw * 1.7f) : bw), dark ? 0xff16382f : 0xff1d6a56, .10f);
        disc[0] = Stuff.kept("crokinole-disc0" + m + dark, () -> disc(m, FourView.mine(dark), 3));
        disc[1] = Stuff.kept("crokinole-disc1" + m + dark, () -> disc(m, dark ? 0xffe2d6bd : 0xff3b3431, 8));
    }

    /** Turned on a lathe: a round edge and a shallow dish, with a little of the grain. */
    private static Bitmap disc(int n, int color, int seed) {
        int[] px = new int[n * n];
        float m = n / 2f;
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float a = (x + .5f - m) / m, b = (y + .5f - m) / m, o = (float) Math.hypot(a, b);
                if (o > 1.05f) continue;
                float slope = o > .84f ? (o - .84f) / .16f * 1.5f : o > .70f ? .10f : o > .58f ? -(o - .58f) / .12f * .55f : -.05f * o;
                float grain = Stuff.noise(a * 9 + seed, b * 1.6f + seed) - .5f;
                float k = o < 1e-3f ? 0 : slope / o;
                px[y * n + x] = Stuff.lit(color, a * k, b * k, 1, .42f, 1 + grain * .16f, clamp((1 - o) * m + .5f, 0, 1));
            }
        });
        return Stuff.of(px, n, n);
    }

    private Bitmap board(int n) {
        int[] px = new int[n * n];
        float mm = 2 * RAIL / n;
        int maple = dark ? 0xffb98f5e : 0xffe0b87f, inner = dark ? 0xffc79f6d : 0xffecc994, walnut = dark ? 0xff4a3022 : 0xff6d4630, line = dark ? 0xff33231a : 0xff4b3325;
        float[] rings = {102, 203, 305};
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float a = (x + .5f) * mm - RAIL, b = (y + .5f) * mm - RAIL, o = (float) Math.hypot(a, b);
                if (o > RAIL + mm) continue;
                float nx = a / Math.max(1, o), ny = b / Math.max(1, o);
                int c;
                if (o > 362) {
                    // The rail around it, as round as a bow.
                    float t = (o - 371) / 9, turn = (float) Math.atan2(b, a);
                    float grain = Stuff.noise(turn * 60 + 200, o * .35f) - .5f + (Stuff.noise(turn * 14 + 50, o * .12f) - .5f) * .8f;
                    c = Stuff.lit(walnut, nx * t * 1.1f, ny * t * 1.1f, 1, .45f, 1 + .15f * grain, 1);
                } else if (o > EDGE) {
                    // The ditch, where the light only reaches the far side.
                    float t = (o - EDGE) / 32, grain = Stuff.noise(a * .25f, b * .03f) - .5f;
                    c = Stuff.lit(Stuff.shade(walnut, -.38f), t > .72f ? -nx * .8f : 0, t > .72f ? -ny * .8f : 0, 1, .10f, 1 + .14f * grain, 1);
                    float in = clamp(.5f + (-nx * .46f - ny * .6f) * .9f, 0, 1);
                    c = Stuff.blend(c, 0xff000000, clamp(1 - t * 1.1f, 0, 1) * (.35f + .45f * (1 - in)) + .12f);
                } else {
                    int wood = o < 102 ? inner : maple;
                    float bend = Stuff.noise(a * .010f + 4, b * .0035f) * 9 + Stuff.noise(a * .045f, b * .01f + 9) * 1.2f, ring = (a * .045f + bend + 40) % 1;
                    float grain = (ring < .8f ? ring / .8f : (1 - ring) / .2f) * -.085f + .06f * (Stuff.noise(a * 1.4f, b * .04f) - .5f);
                    float flame = Stuff.noise(a * .018f + 20, b * .06f) - .5f;
                    float lip = o > EDGE - 5 ? (o - EDGE + 5) / 5 : 0;
                    c = Stuff.lit(wood, nx * lip * 1.2f, ny * lip * 1.2f, 1, .30f, 1 + grain + .07f * flame, 1);
                    // Lines of dark wood that were let in.
                    float near = 99;
                    for (float q : rings) near = Math.min(near, Math.abs(o - q));
                    if (o > 102 && o < 305) near = Math.min(near, Math.abs(Math.abs(a) - Math.abs(b)) * .7071f);
                    float wide = 1.35f;
                    c = Stuff.blend(c, line, clamp((wide - near) / mm + .5f, 0, 1) * .88f);
                    if (o < HOLE + 3) {
                        float t = clamp((o - HOLE) / 3, 0, 1);
                        int deep = Stuff.blend(0xff1a120d, 0xff4d3423, clamp(.35f + (ny * .6f + nx * .46f) * .6f, 0, 1));
                        c = Stuff.blend(o < HOLE ? deep : Stuff.lit(wood, -nx * (1 - t) * 1.4f, -ny * (1 - t) * 1.4f, 1, .3f, .92f, 1), c, o < HOLE ? 0 : t);
                    }
                }
                Stuff.put(px, y * n + x, c >> 16 & 255, c >> 8 & 255, c & 255, clamp((RAIL - o) / mm + .5f, 0, 1));
            }
        });
        Bitmap out = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888);
        out.setPixels(px, 0, n, 0, 0, n, n);
        Canvas c = new Canvas(out);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setTypeface(on.getResources().getFont(R.font.inter));
        q.setFontVariationSettings("'wght' 600");
        q.setTextAlign(Paint.Align.CENTER);
        q.setTextSize(22 / mm);
        q.setColor(Stuff.clear(line, .75f));
        // What the rings are worth, burnt into the wood.
        String[] worth = {"15", "10", "5"};
        float[] at = {66, 152, 254};
        for (int i = 0; i < 3; i++) c.drawText(worth[i], n / 2f, n / 2f + at[i] / mm + 6 / mm, q);
        return out;
    }

    // -- the game

    private void read(JSONObject v) {
        side = v.optInt("side");
        points = v.optInt("mine");
        theirPoints = v.optInt("theirs");
        by = v.optString("by").equals("me");
        holes = pair(v.optString("holes", "0 0"));
        left = pair(v.optString("left", "8 8"));
        discs = new float[2 * EACH][];
        String all = v.optString("discs");
        if (all.isEmpty()) return;
        for (String one : all.split(" ")) {
            String[] n = one.split(",");
            int k = Integer.parseInt(n[0]), s = side == 0 ? 1 : -1;
            discs[k] = new float[] {s * Integer.parseInt(n[1]) / 64f, s * Integer.parseInt(n[2]) / 64f, Integer.parseInt(n[3])};
        }
    }

    private static int[] pair(String s) {
        String[] n = s.split(" ");
        return new int[] {Integer.parseInt(n[0]), Integer.parseInt(n[1])};
    }

    private boolean ours(int k) { return k / EACH == side; }

    @Override void rest() {
        super.rest();
        read(v);
        for (int i = 0; i < gone.length; i++) gone[i] = null;
        sliding = aiming = false;
        pop.set(0);
        up.to = turn() ? 1 : 0;
        if (!Look.moves() || !live || getWidth() == 0) up.set(up.to);
        if (turn() && blocked(place)) place = free(place);
    }

    private boolean ready() { return turn() && !sent && phase == REST; }

    @Override float linger() { return .45f; }

    @Override String note() { return turn() ? "" : note; }

    @Override void launch(Step s) {
        if (s != null) read(s.before);
        for (int i = 0; i < gone.length; i++) gone[i] = null;
        up.set(0);
        aiming = sliding = false;
        note = "";
        if (ours) for (int[] one : track.events) if (one[1] == Step.Track.TABLE && ours(one[2]))
            note = one[3] == 1 ? "It didn\'t hit one of theirs, so it was removed." : "It landed on the outer line, so it was removed.";
        sound(Tones.CLACK, .3f, .8f);
        if (ours) feel(false);
    }

    @Override void happens(int what, int a, int b, float hard) {
        float[] p = where(a);
        switch (what) {
            case Step.Track.BALL -> {
                sound(Tones.CLACK, .15f + .85f * hard, 1 + (a * 7 + b * 3) % 5 * .02f);
                if (hard > .25f) feel(false);
            }
            case Step.Track.CUSHION -> sound(Tones.CLACK, .15f + .5f * hard, 1.45f);
            case Step.Track.POCKET -> {
                sound(Tones.POCKET, .8f, 1);
                feel(true);
                gone[a] = new float[] {2, 0, p[0], p[1]};
                popped = 20;
                popX = 0;
                popY = 0;
                pop.set(0);
                pop.to = 1;
            }
            case Step.Track.MISS -> {
                sound(Tones.WOOD, .25f + .5f * hard, .7f);
                gone[a] = new float[] {3, 0, p[0], p[1]};
            }
            default -> {
                sound(Tones.WOOD, .25f, 1.2f);
                gone[a] = new float[] {1, 0, p[0], p[1]};
                // It was in the hole, but it had to touch another one.
                if (b == 1 && track.at(Math.max(0, event0() - 2), a, 0) == Step.Track.NOWHERE) popped = 0;
            }
        }
    }

    private int event0() { return track.events[event - 1][0]; }

    /** Where a disc was just before what happens to it now. */
    private float[] where(int k) {
        int s = side == 0 ? 1 : -1;
        for (int i = Math.min(track.count - 1, event0()); i >= 0; i--)
            if (track.at(i, k, 0) != Step.Track.NOWHERE) return new float[] {s * track.at(i, k, 0) / 64f, s * track.at(i, k, 1) / 64f};
        return new float[2];
    }

    @Override boolean moves(float dt) {
        boolean more = up.tick(dt) | pop.tick(dt);
        for (float[] g : gone) if (g != null && g[1] < 1) {
            g[1] = Math.min(1, g[1] + dt / (g[0] == 2 ? .30f : .34f));
            more = true;
        }
        return more || aiming || sliding;
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (board == null || disc[1] == null || getWidth() == 0) return;
        lay();
        see();
        cut(c);
        p.setShader(null);
        p.setColor(-1);
        c.drawBitmap(cloth, null, box, p);
        float n = RAIL * u;
        Stuff.shadow(c, cx + n * .05f, cy + n * .09f, n * 1.22f, n * 1.22f, dark ? .85f : .7f);
        Stuff.shadow(c, cx + n * .02f, cy + n * .04f, n * 1.10f, n * 1.10f, .5f);
        r.set(cx - n, cy - n, cx + n, cy + n);
        p.setColor(-1);
        c.drawBitmap(board, null, r, p);
        gloss(c);
        if (ready()) quarter(c);
        boolean moving = phase != REST && track != null;
        // Those that fell are below, then the shadows of the others, then they and the pegs.
        for (int k = 0; k < 2 * EACH; k++) if (gone[k] != null) leaves(c, k, gone[k]);
        for (int pass = 0; pass < 2; pass++)
            for (int k = 0; k < 2 * EACH; k++) {
                float x, y;
                if (moving) {
                    int f = (int) (time * 128);
                    if (gone[k] != null || track.at(f, k, 0) == Step.Track.NOWHERE) continue;
                    int s = side == 0 ? 1 : -1;
                    x = s * track.between(time, k, 0) / 64;
                    y = s * track.between(time, k, 1) / 64;
                } else {
                    if (discs[k] == null) continue;
                    x = discs[k][0];
                    y = discs[k][1];
                }
                if (pass == 0) under(c, x, y, 1);
                else lie(c, k, x, y, 1, 1);
            }
        pegs(c);
        if (ready()) hand(c);
        if (live && pop.at > .01f && phase != REST && popped > 0) badge(c, "20", px(popX), py(popY) - 48 * d, pop.at, dark ? 0xffe3bd5c : 0xffe9bf55, 0xff241d08);
        c.restore();
        if (live) scores(c);
    }

    /** The lamp in the varnish. */
    private void gloss(Canvas c) {
        c.save();
        path.rewind();
        path.addCircle(cx, cy, EDGE * u, Path.Direction.CW);
        c.clipPath(path);
        float n = EDGE * u;
        p.setShader(new LinearGradient(cx - n, cy - n, cx + n, cy + n, new int[] {dark ? 0x2efff4dc : 0x4cffffff, 0x00ffffff, 0x00000000, dark ? 0x40000000 : 0x24000000}, new float[] {0, .42f, .6f, 1}, Shader.TileMode.CLAMP));
        c.drawRect(cx - n, cy - n, cx + n, cy + n, p);
        p.setShader(null);
        c.restore();
    }

    private void under(Canvas c, float x, float y, float dim) {
        float n = DISC * u;
        Stuff.shadow(c, px(x) + n * .30f, py(y) + n * .42f, n * 1.45f, n * 1.45f, .62f * dim);
    }

    private void lie(Canvas c, int k, float x, float y, float big, float seen) {
        float n = DISC * u * big, a = px(x), b = py(y);
        p.setColor(-1);
        p.setAlpha((int) (255 * clamp(seen, 0, 1)));
        r.set(a - n, b - n, a + n, b + n);
        c.drawBitmap(disc[ours(k) ? 0 : 1], null, r, p);
        p.setAlpha(255);
    }

    private void leaves(Canvas c, int k, float[] g) {
        float t = g[1], x = g[2], y = g[3], o = Math.max(1, (float) Math.hypot(x, y));
        if (t >= 1) return;
        if (g[0] == 2) {
            // Into the hole.
            float m = out(t * 1.6f);
            c.save();
            path.rewind();
            path.addCircle(cx, cy, (HOLE + 1 + 20 * (1 - Math.min(1, t * 4))) * u, Path.Direction.CW);
            c.clipPath(path);
            lie(c, k, x * (1 - m), y * (1 - m), 1 - .16f * smooth(t * 1.4f), 1);
            p.setColor(Stuff.clear(0, .45f * smooth(t * 1.4f)));
            c.drawCircle(cx, cy, HOLE * u, p);
            c.restore();
        } else if (g[0] == 3) {
            // Over the edge, and a little further.
            float far = o + 16 * out(t * 2);
            lie(c, k, x / o * far, y / o * far, 1 - .08f * smooth(t * 3), 1 - smooth(t * 2 - 1));
        } else {
            // Somebody takes it away.
            under(c, x, y, 1 - t);
            lie(c, k, x + 0, y + (ours(k) ? -1 : 1) * 26 * smooth(t), 1 + .22f * smooth(t), 1 - smooth(t));
        }
    }

    private void pegs(Canvas c) {
        for (int i = 0; i < 8; i++) {
            double a = (i + .5) * Math.PI / 4;
            float x = px((float) Math.cos(a) * 102), y = py((float) Math.sin(a) * 102), n = 7 * u;
            Stuff.shadow(c, x + n * .8f, y + n * 1.1f, n * 2.3f, n * 2.3f, .6f);
            p.setColor(dark ? 0xff16352c : 0xff114636);
            c.drawCircle(x, y, n, p);
            p.setColor(dark ? 0xff4f927e : 0xff2f9a7d);
            c.drawCircle(x - n * .15f, y - n * .2f, n * .68f, p);
            p.setColor(0xaaffffff);
            c.drawCircle(x - n * .32f, y - n * .38f, n * .22f, p);
        }
    }

    // -- our turn

    /** Where a disc may be placed: our part of the outer line. */
    private void quarter(Canvas c) {
        float n = LINE * u, a = (float) Math.toDegrees(ASIDE), seen = smooth(up.at);
        r.set(cx - n, cy - n, cx + n, cy + n);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(DISC * 2.3f * u);
        p.setColor(Stuff.clear(FourView.mine(dark), (sliding ? .34f : .20f) * seen));
        c.drawArc(r, 90 - a, 2 * a, false, p);
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setStyle(Paint.Style.FILL);
    }

    private float handX() { return (float) Math.sin(place) * LINE; }

    private float handY() { return -(float) Math.cos(place) * LINE; }

    private float[] pull() {
        float x = sx - fx, y = sy - fy, l = (float) Math.hypot(x, y);
        // Which way it goes, against the pull, and only onto the board.
        double way = Math.atan2(-y, x) - Math.PI / 2 - place;
        while (way < -Math.PI) way += 2 * Math.PI;
        while (way > Math.PI) way -= 2 * Math.PI;
        way = clamp((float) way, -1.35f, 1.35f);
        return new float[] {(float) way, clamp((l / d - 8) / (PULL - 8), 0, 1)};
    }

    private void hand(Canvas c) {
        float x = handX(), y = handY(), in = up.at;
        int k = side * EACH;
        boolean first = left[0] == EACH;
        if (aiming) {
            float[] a = pull();
            double way = Math.PI / 2 + place + a[0];
            float ux = (float) Math.cos(way), uy = -(float) Math.sin(way), n = DISC * u, l = a[1] * PULL * d;
            if (a[1] > 0) {
                int hot = Stuff.blend(FourView.mine(false), 0xffc4513f, smooth(a[1] * 1.4f - .4f));
                // The band behind it, and the way before it.
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setStrokeWidth(5 * d);
                p.setColor(Stuff.clear(hot, .85f));
                c.drawLine(px(x) - ux * n * 1.3f, py(y) - uy * n * 1.3f, px(x) - ux * (n * 1.3f + l), py(y) - uy * (n * 1.3f + l), p);
                p.setStrokeCap(Paint.Cap.BUTT);
                float far = (70 + 330 * a[1]) * u;
                for (float t = n * 1.6f; t < far; t += 9 * d) {
                    p.setColor(Stuff.clear(dark ? 0xff10201b : 0xff23352f, .75f * (1 - t / far)));
                    c.drawCircle(px(x) + ux * t, py(y) + uy * t, 2.1f * d, p);
                }
                font(14 * sp, 650, -1, Paint.Align.CENTER);
                float tx = px(x) - ux * (n * 1.3f + l + 26 * d), ty = Math.min(box.bottom - 16 * d, py(y) - uy * (n * 1.3f + l + 22 * d));
                String t = Math.round(a[1] * 100) + "%";
                float w = p.measureText(t) / 2 + 9 * d;
                p.setColor(0x73000000);
                c.drawRoundRect(tx - w, ty - 13 * sp, tx + w, ty + 13 * sp, 13 * sp, 13 * sp, p);
                p.setColor(-1);
                text(c, t, tx, ty);
            }
        }
        float lift = (sliding || aiming ? 1.12f : 1) * (1 + (1 - in) * .5f);
        Stuff.shadow(c, px(x) + DISC * u * .4f * lift, py(y) + DISC * u * .6f * lift, DISC * u * 1.6f * lift, DISC * u * 1.6f * lift, .6f * clamp(in, 0, 1));
        // A ring around it, so that it is found.
        if (!aiming) {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2 * d);
            p.setColor(Stuff.clear(-1, .85f * smooth(in)));
            c.drawCircle(px(x), py(y), DISC * u * 1.45f * lift, p);
            p.setStyle(Paint.Style.FILL);
        }
        lie(c, k, x, y, lift, in * 1.5f);
        if (!sliding && !aiming && first) hint(c, "Pull back and let go. Drag along the line to move it", cx, Math.max(py(-RAIL) + 30 * d, py(y) + 70 * d));
    }

    private boolean blocked(double at) {
        float x = (float) Math.sin(at) * LINE, y = -(float) Math.cos(at) * LINE;
        for (float[] o : discs) if (o != null && Math.hypot(o[0] - x, o[1] - y) < 2 * DISC + .6f) return true;
        return false;
    }

    /** The closest place on the line where nothing lies. */
    private double free(double at) {
        at = Math.max(-ASIDE + .002, Math.min(ASIDE - .002, at));
        for (double off = 0; off < 2 * ASIDE; off += .004) {
            if (at + off < ASIDE && !blocked(at + off)) return at + off;
            if (at - off > -ASIDE && !blocked(at - off)) return at - off;
        }
        return at;
    }

    // -- the points

    private void scores(Canvas c) {
        boolean wide = lying(), over = Games.over(e);
        float a = wide ? box.right + 12 * d : box.left + 8 * d, b = wide ? getWidth() - 10 * d : box.right - 8 * d, top = box.top + 8 * d, high = 60 * sp, gap = 8 * d, w = (b - a - gap) / 2;
        for (int i = 0; i < 2; i++) {
            boolean me = i == 0, on = phase == REST ? by == me && !over : ours == me;
            float x = a + i * (w + gap);
            plate(c, x, top, x + w, top + high, 16 * d);
            if (on) {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(2 * d);
                p.setColor(color(R.color.accent));
                float in = lying() ? d : 4 * d; // On the cloth, a ring at the very edge would melt into it.
                c.drawRoundRect(x + in, top + in, x + w - in, top + high - in, 16 * d - in, 16 * d - in, p);
                p.setStyle(Paint.Style.FILL);
            }
            font(13 * sp, 550, color(R.color.ink), Paint.Align.LEFT);
            text(c, me ? "You" : who, x + 13 * d, top + 17 * sp, w * .5f);
            font(26 * sp, 680, color(R.color.ink), Paint.Align.LEFT);
            text(c, "" + (me ? points : theirPoints), x + 13 * d, top + 41 * sp);
            if (holes[i] > 0) {
                font(12 * sp, 600, color(R.color.accent), Paint.Align.RIGHT);
                text(c, holes[i] + " × 20", x + w - 12 * d, top + 17 * sp);
            }
            // The discs that are left.
            int k = left[i] - (phase != REST && ours == me ? 1 : 0);
            float n = Math.min(5.2f * d, (w - 80 * sp) / EACH / 2.2f), step = n * 2.15f;
            for (int j = 0; j < EACH; j++) {
                float cx = x + w - 12 * d - n - j * step, cy = top + 42 * sp;
                p.setColor(j < k ? me ? FourView.mine(dark) : dark ? 0xffe2d6bd : 0xff3b3431 : Stuff.clear(color(R.color.ink), .14f));
                c.drawCircle(cx, cy, j < k ? n * .9f : n * .4f, p);
            }
        }
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!ready()) return super.onTouchEvent(m);
        float x = m.getX(), y = m.getY();
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (y < box.top + head()) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                float hx = px(handX()), hy = py(handY()), off = (float) Math.hypot(x - cx, y - cy) - LINE * u;
                double at = Math.atan2(x - cx, y - cy);
                // On the line beside the disc it is moved, and everywhere else it is pulled.
                sliding = Math.hypot(x - hx, y - hy) > 30 * d && Math.abs(off) < 24 * d && Math.abs(at) < ASIDE + .12;
                aiming = !sliding;
                sx = fx = x;
                sy = fy = y;
                strong = 0;
                if (sliding) slide(at);
                feel(false);
            }
            case MotionEvent.ACTION_MOVE -> {
                fx = x;
                fy = y;
                if (sliding) slide(Math.atan2(x - cx, y - cy));
                else if (aiming) {
                    float q = pull()[1];
                    if ((int) (q * 10) != (int) (strong * 10)) feel(false);
                    strong = q;
                }
            }
            case MotionEvent.ACTION_UP -> {
                performClick();
                fx = x;
                fy = y;
                if (aiming) loose();
                aiming = sliding = false;
            }
            default -> aiming = sliding = false;
        }
        wake();
        return true;
    }

    private void slide(double at) {
        double was = place;
        place = free(at);
        if ((int) (was * 24) != (int) (place * 24)) feel(false);
    }

    private void loose() {
        float[] a = pull();
        if (a[1] <= 0) return;
        int at = (int) Math.round(place / (2 * Math.PI) * 65536), way = (int) Math.round(a[0] / (2 * Math.PI) * 65536);
        int power = Math.round(LEAST + (MOST - LEAST) * (float) Math.pow(a[1], 1.7));
        send(String.format("%04x%04x%04x", at & 0xffff, way & 0xffff, power));
    }

    @Override String say() {
        int[] on = new int[2];
        for (int k = 0; k < 2 * EACH; k++) if (discs[k] != null) on[ours(k) ? 0 : 1]++;
        return "You have " + points + " points with " + on[0] + " discs on the board, they have " + theirPoints + " with " + on[1] + ". You have " + left[0] + " discs left.";
    }
}
