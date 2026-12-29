package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import org.json.JSONObject;

/** A dart board under a lamp. Everything is in millimetres from its middle, and the darts are drawn as they fly, in depth. */
final class DartsView extends FlickView {
    /** From the hand to the board, and from the eye to the hand. The eye is a little above the hand. */
    private static final float FAR = 2370, BACK = 620, EYE = 100, CLIMB = .21256f, EDGE = 226;
    private static final int[] NUMBERS = {20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5};
    /** The length of a dart, and where its barrel, its shaft and its flights begin. */
    private static final float LONG = 152, BARREL = 32, SHAFT = 82, FLIGHT = 110;

    private int left, theirLeft, more;
    private String last = "", theirLast = "";
    private boolean by, whose;
    /** x, z, number and how often it counts. */
    private int[][] darts = {};
    private final float[] shake = new float[4];

    private Bitmap board, wall;
    private float s, f, mx, my;
    private final Spring look = new Spring(70, 17), pop = new Spring(260, 17), up = new Spring(420, 30), sum = new Spring(200, 19);
    private float lookX, lookZ, gone, since;

    private boolean held;
    /** Where the dart in the hand is, away from where it rests. */
    private float hx, hy, fx, fy, sx, sy, tilt;
    private float fromX, fromY;
    /** What the last dart was worth, once it is there. */
    private int[] landed;
    private boolean fell;

    private final Path path = new Path();
    private final RectF r = new RectF();

    DartsView(MainActivity on) { super(on); }

    // -- the eye

    private float head() { return live && !lying() ? 78 * sp + 8 * d : 0; }

    private void see() {
        float top = box.top + head(), h = box.bottom - top, near = clamp(look.at, 0, 1.1f);
        s = Math.min(box.width() * (live ? .94f : .97f), h * (live ? .90f : .97f)) / 2 / EDGE;
        float x = box.centerX(), y = live && !lying() ? top + Math.max(EDGE * s + 10 * d, h * .40f) : top + h / 2;
        s *= 1 + .75f * near;
        x -= lookX * s * near * .85f;
        y += lookZ * s * near * .85f;
        f = s * (FAR + BACK);
        mx = x;
        my = y - EYE * s;
    }

    private float px(float x, float y) { return mx + x / Math.max(80, y + BACK) * f; }

    private float py(float y, float z) { return my - (z - EYE) / Math.max(80, y + BACK) * f; }

    @Override RectF core() {
        lay();
        float n = look.at;
        look.at = 0;
        see();
        look.at = n;
        float b = s * EDGE / .97f;
        return new RectF(px(0, FAR) - b, py(FAR, 0) - b, px(0, FAR) + b, py(FAR, 0) + b);
    }

    @Override int[] colors() { return dark ? new int[] {0xff1c4b3f, 0xff143a31} : new int[] {0xff3f8570, 0xff357361}; }

    // -- what is made once

    @Override void fit(float w, float h) {
        float bw = boxWide(w, h), wide = live ? Math.min(bw * .94f, h) : bw;
        int n = Math.round(Math.min(1500, wide * (live ? 1.4f : 1.2f)));
        board = Stuff.kept("darts-board" + n + dark, () -> board(n));
        wall = Stuff.kept("darts-wall" + dark, () -> wall(720, 720));
    }

    /** Boards of painted wood, side by side, 1,800 mm wide. */
    private Bitmap wall(int w, int h) {
        int[] px = new int[w * h];
        int paint = dark ? 0xff1c4b3f : 0xff3f8570;
        Stuff.rows(h, y -> {
            for (int x = 0; x < w; x++) {
                float a = x * 1800f / w, b = y * 1800f / h, k = (a + 75) % 150, edge = Math.min(k, 150 - k);
                int plank = (int) ((a + 75) / 150);
                // Beveled where two of them meet.
                float slope = edge < 7 ? (k < 75 ? -1 : 1) * (1 - edge / 7) * .75f : 0;
                float grain = Stuff.noise(a * .35f + plank * 31, b * .012f) - .5f + (Stuff.noise(a * 1.1f, b * .05f + plank * 7) - .5f) * .6f;
                float tone = 1 + .05f * (Stuff.noise(plank * 5.3f, 1) - .5f) * 2 + .055f * grain;
                px[y * w + x] = Stuff.lit(paint, slope + grain * .05f, .02f, 1, .10f, tone * (edge < 1.6f ? .55f : 1), 1);
            }
        });
        return Stuff.of(px, w, h);
    }

    private Bitmap board(int n) {
        int[] px = new int[n * n];
        float mm = 2 * EDGE / n;
        int light = dark ? 0xffd9ccad : 0xffeadfc3, black = dark ? 0xff1c2321 : 0xff222a27, red = dark ? 0xffa93f31 : 0xffbf4836, green = dark ? 0xff1f7a62 : 0xff1c7a60;
        float[] rings = {6.5f, 16, 99, 107, 162, 170};
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float a = (x + .5f) * mm - EDGE, b = (y + .5f) * mm - EDGE, o = (float) Math.hypot(a, b);
                if (o > EDGE + mm) continue;
                double turn = Math.atan2(a, -b) / (Math.PI / 10);
                int i = (int) Math.floor(turn + .5) & 0x7fffffff;
                boolean even = Math.floorMod((int) Math.floor(turn + .5), 2) == 0;
                int c;
                if (o < 6.5f) c = red;
                else if (o < 16) c = green;
                else if (o < 170) c = o >= 99 && o < 107 || o >= 162 ? even ? red : green : even ? black : light;
                else c = black;
                // The ends of the fibers, pressed together.
                float fine = Stuff.noise(a * 1.7f, b * 1.7f) - .5f, deep = Stuff.noise(a * .5f + 9, b * .5f) - .5f, wide = Stuff.noise(a * .03f, b * .03f + 5) - .5f;
                float lip = o > 214 ? (o - 214) / 12 : 0, nx = a / o * lip * 1.3f, ny = b / o * lip * 1.3f;
                c = Stuff.lit(c, nx + fine * (o < 170 ? .26f : .05f), ny + deep * .14f, 1, o < 170 ? .04f : .22f, 1 + (o < 170 ? .13f * fine + .07f * deep : 0) + .06f * wide, 1);
                // Wire, with the light on its upper side.
                float near = 99, dir = 0;
                for (float q : rings) if (Math.abs(o - q) < Math.abs(near)) {
                    near = o - q;
                    dir = (a * -.46f + b * -.60f) / o * Math.signum(near);
                }
                if (o > 16 && o < 176) {
                    double t = turn + .5 - Math.floor(turn + .5), side = Math.min(t, 1 - t) * (Math.PI / 10) * o * (t < .5 ? 1 : -1);
                    if (Math.abs(side) < Math.abs(near)) {
                        near = (float) side;
                        // Across the wire: to the side of a larger angle.
                        dir = (-b / o * -.46f + a / o * -.60f) * Math.signum(near);
                    }
                }
                float in = clamp((.95f - Math.abs(near)) / mm + .5f, 0, 1);
                float under = clamp(1 - (Math.abs(near) - .9f) / 2.2f, 0, 1) * (dir < 0 ? .42f : .10f);
                c = Stuff.blend(c, 0xff000000, under);
                float bow = clamp(Math.abs(near) / .95f, 0, 1);
                int steel = Stuff.shade(dark ? 0xff9aa19c : 0xffb9beb8, clamp(dir * bow * .8f + .10f, -.6f, .6f));
                c = Stuff.blend(c, steel, in);
                Stuff.put(px, y * n + x, c >> 16 & 255, c >> 8 & 255, c & 255, clamp((EDGE - o) / mm + .5f, 0, 1));
            }
        });
        Bitmap out = Bitmap.createBitmap(n, n, Bitmap.Config.ARGB_8888);
        out.setPixels(px, 0, n, 0, 0, n, n);
        // The numbers, bent out of the same wire.
        Canvas c = new Canvas(out);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setTypeface(on.getResources().getFont(R.font.inter));
        q.setFontVariationSettings("'wght' 500");
        q.setTextAlign(Paint.Align.CENTER);
        float one = 1 / mm, size = 31 * one;
        q.setTextSize(size);
        for (int i = 0; i < 20; i++) {
            c.save();
            c.rotate(i * 18, n / 2f, n / 2f);
            c.translate(n / 2f, n / 2f - 193 * one);
            if (i > 5 && i < 15) c.rotate(180);
            q.setColor(0x80000000);
            c.drawText("" + NUMBERS[i], 1.4f * one, size * .36f + 1.8f * one, q);
            q.setColor(dark ? 0xffd6d2c4 : 0xfff3ecdb);
            c.drawText("" + NUMBERS[i], 0, size * .36f, q);
            c.restore();
        }
        return out;
    }

    // -- the game

    private void read(JSONObject v) {
        left = v.optInt("mine", 301);
        theirLeft = v.optInt("theirs", 301);
        more = v.optInt("left", 3);
        last = v.optString("last");
        theirLast = v.optString("their-last");
        by = v.optString("by").equals("me");
        whose = v.optString("whose").equals("me");
        String all = v.optString("darts");
        String[] each = all.isEmpty() ? new String[0] : all.split(" ");
        darts = new int[Math.min(3, each.length)][4];
        for (int i = 0; i < darts.length; i++) {
            String[] n = each[i].split(",");
            for (int k = 0; k < 4; k++) darts[i][k] = Integer.parseInt(n[k]);
        }
    }

    @Override void rest() {
        super.rest();
        read(v);
        held = false;
        landed = null;
        fell = false;
        look.to = 0;
        pop.set(0);
        sum.set(0);
        gone = turn() && more == 3 && darts.length > 0 ? 1e-3f : 0;
        hx = hy = tilt = 0;
        up.to = turn() ? 1 : 0;
        if (!Look.moves() || !live || getWidth() == 0) {
            look.set(0);
            up.set(up.to);
            if (gone > 0) gone = 1;
        }
    }

    private boolean ready() { return turn() && !sent && phase == REST; }

    @Override float pace() { return .80f; }

    /** Whether this dart was the last of a turn. */
    private boolean done() { return landed != null && (more == 1 || now() <= 0); }

    @Override float linger() { return done() ? 1.95f : 1.0f; }

    /** What is left for whoever throws, with the dart that has just landed. */
    private int now() { return (ours ? left : theirLeft) - (landed == null ? 0 : landed[2] * landed[3]); }

    @Override void launch(Step s) {
        landed = null;
        fell = false;
        since = 0;
        pop.set(0);
        sum.set(0);
        if (s != null) {
            read(s.before);
            fromX = fromY = 0;
        } else {
            fromX = restX() + hx - px(0, 0);
            fromY = restY() + hy - py(0, 0);
        }
        // The hand is empty until it takes the next one.
        up.set(0);
        if (more == 3 && darts.length > 0 && gone == 0) gone = 1e-3f;
        sound(Tones.WHOOSH, .35f, 1.5f);
        if (ours) feel(false);
    }

    @Override void happens(int what, int a, int b, float hard) {
        int end = track.count - 1;
        landed = new int[] {track.at(end, 0, 0), track.at(end, 0, 2), a, b};
        fell = what == Step.Track.MISS;
        since = 0;
        shake[3] = 1;
        if (fell) sound(Tones.WOOD, .5f, .8f);
        else sound(Tones.THUNK, .8f, 1.35f);
        feel(!fell);
        pop.set(0);
        pop.to = 1;
        lookX = clamp(landed[0] / 8f, -190, 190);
        lookZ = clamp(landed[1] / 8f, -190, 190);
        look.to = .55f;
        if (now() == 0) sound(Tones.WIN, .7f, 1);
    }

    @Override boolean moves(float dt) {
        boolean go = look.tick(dt) | pop.tick(dt) | up.tick(dt) | sum.tick(dt);
        if (shake[3] > 0) shake[3] = Math.max(0, shake[3] - dt * 2.2f);
        if (gone > 0 && gone < 1) {
            gone = Math.min(1, gone + dt / .34f);
            go = true;
        }
        if (landed != null) {
            since += dt;
            if (since > .72f && done()) {
                sum.to = 1;
                look.to = 0;
            }
            if (since > .62f && !done()) look.to = 0;
        }
        if (held) {
            // It is in the finger at once, and leans the way it is moved.
            float want = clamp((fx - sx) / (60 * d), -1, 1);
            tilt += (want - tilt) * Math.min(1, real * 14);
            go = true;
        } else if (phase == REST && (hx != 0 || hy != 0 || tilt != 0)) {
            float k = (float) Math.exp(-real * 16);
            hx = Math.abs(hx) < .5f ? 0 : hx * k;
            hy = Math.abs(hy) < .5f ? 0 : hy * k;
            tilt = Math.abs(tilt) < .01f ? 0 : tilt * k;
            go = true;
        }
        return go;
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (board == null || wall == null || getWidth() == 0) return;
        lay();
        see();
        cut(c);
        p.setShader(null);
        p.setColor(-1);
        float x = px(0, FAR), y = py(FAR, 0), w = 900 * s;
        for (int i = -1; i <= 1; i++) for (int k = -1; k <= 1; k++) {
            r.set(x + (2 * i - 1) * w, y + (2 * k - 1) * w, x + (2 * i + 1) * w + 1, y + (2 * k + 1) * w + 1);
            if (r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) c.drawBitmap(wall, null, r, p);
        }
        float n = EDGE * s;
        // The lamp hangs above it, so its shadow falls down and a little to the right.
        Stuff.shadow(c, x + n * .10f, y + n * .20f, n * 1.42f, n * 1.42f, dark ? .85f : .75f);
        r.set(x - n, y - n, x + n, y + n);
        p.setColor(-1);
        c.drawBitmap(board, null, r, p);
        p.setShader(light(x, y, n));
        c.drawRect(box, p);
        p.setShader(null);
        stuck(c);
        if (phase == FLYING && landed == null && track != null) flying(c);
        if (live) hand(c);
        if (live && landed != null) worth(c);
        c.restore();
        if (live) scores(c);
    }

    private android.graphics.Shader lamp;
    private float lampX, lampY, lampN;

    private android.graphics.Shader light(float x, float y, float n) {
        if (lamp == null || lampX != x || lampY != y || lampN != n) {
            lampX = x;
            lampY = y;
            lampN = n;
            lamp = new android.graphics.RadialGradient(x - n * .15f, y - n * .55f, n * 2.5f, new int[] {Stuff.clear(0xfffff1cf, dark ? .13f : .16f), 0x00fff1cf, Stuff.clear(0, dark ? .35f : .22f), Stuff.clear(0, dark ? .62f : .42f)},
                new float[] {0, .40f, .75f, 1}, android.graphics.Shader.TileMode.CLAMP);
        }
        return lamp;
    }

    /** A number that belongs to a place, so that no two darts hang the same way. */
    private static float own(float x, float z) {
        float n = (float) Math.sin(x * 12.99f + z * 78.23f) * 437.58f;
        return n - (float) Math.floor(n);
    }

    private void stuck(Canvas c) {
        float away = smooth(gone);
        if (away < 1 || gone == 0) {
            for (int i = 0; i < darts.length; i++) shade(c, darts[i][0] / 8f, darts[i][1] / 8f, 1 - away, darts[i]);
            for (int i = 0; i < darts.length; i++) stand(c, darts[i], whose, 0, away);
        }
        if (landed == null || phase == REST) return;
        if (!fell) {
            shade(c, landed[0] / 8f, landed[1] / 8f, 1, landed);
            stand(c, landed, ours, shake[3], 0);
        } else if (since < .5f) {
            // It hits the wood and falls.
            float t = since, x = landed[0] / 8f, z = landed[1] / 8f - 4905 * t * t;
            float a = -1 + 5 * t;
            dart(c, x, FAR - 40 - 500 * t, z, 0, -(float) Math.cos(a), (float) Math.sin(a), t * 9, ours, 0, 0, 1);
        }
    }

    private void stand(Canvas c, int[] at, boolean mine, float shaking, float away) {
        if (at[3] == 0 && Math.hypot(at[0], at[1]) > EDGE * 8) return;
        float x = at[0] / 8f, z = at[1] / 8f, own = own(at[0], at[1]);
        float wave = shaking <= 0 ? 0 : shaking * shaking * (float) Math.sin((1 - shaking) * 46) * .10f;
        dart(c, x, FAR + 9 - away * 700, z - away * 60, -x / FAR + (own - .5f) * .05f, -1, CLIMB - 2 * z / FAR + (own - .5f) * .06f + wave, roll(at[0], at[1]), mine, 0, 0, 1 - away);
    }

    private float roll(float x, float z) { return .55f + own(z, x) * .5f; }

    /** What a dart in the board throws onto it. */
    private void shade(Canvas c, float x, float z, float dim, int[] at) {
        if (at[3] == 0 && Math.hypot(x, z) > EDGE) return;
        float a = px(x, FAR), b = py(FAR, z), e = a + 52 * s, g = b + 66 * s;
        p.setStrokeCap(Paint.Cap.ROUND);
        for (int i = 0; i < 3; i++) {
            p.setStrokeWidth((3 + i * 3.5f) * s);
            p.setColor(Stuff.clear(0, .16f * dim));
            c.drawLine(a, b, e, g, p);
        }
        p.setStrokeCap(Paint.Cap.BUTT);
        Stuff.shadow(c, e, g, 26 * s, 24 * s, .42f * dim);
    }

    private void flying(Canvas c) {
        float t = Math.max(0, time), x = track.between(t, 0, 0) / 8, y = track.between(t, 0, 1) / 8, z = track.between(t, 0, 2) / 8;
        int end = track.count - 1;
        float ex = track.at(end, 0, 0) / 8f, ez = track.at(end, 0, 2) / 8f, off = FAR - y;
        if (off < 900) Stuff.shadow(c, px(x + off * .34f, FAR), py(FAR, z - off * .43f), (18 + off * .05f) * s, (18 + off * .05f) * s, .4f * (1 - off / 900));
        float up = CLIMB - 2 * (FAR * CLIMB - ez) / FAR * (y / FAR), k = (float) Math.exp(-t * 11) * BACK / (y + BACK);
        float spin = roll(track.at(end, 0, 0), track.at(end, 0, 2)) - (track.seconds() - t) * 9;
        dart(c, x, y, z, -ex / FAR, -1, -up, spin, ours, fromX * k, fromY * k, ours ? 1 : smooth(t / .08f));
    }

    // -- a dart

    /** A place in the picture, and how large a millimetre is there. */
    private final float[] q = new float[3], q2 = new float[3];

    private void at(float x, float y, float z, float ox, float oy, float[] to) {
        float deep = Math.max(80, y + BACK);
        to[2] = f / deep;
        to[0] = mx + x * to[2] + ox;
        to[1] = my - (z - EYE) * to[2] + oy;
    }

    /** With its tip at a place, and which way it is from there to its end. */
    private void dart(Canvas c, float x, float y, float z, float ax, float ay, float az, float roll, boolean mine, float ox, float oy, float seen) {
        if (seen <= .02f) return;
        float l = (float) Math.sqrt(ax * ax + ay * ay + az * az);
        ax /= l;
        ay /= l;
        az /= l;
        p.setShader(null);
        p.setStyle(Paint.Style.FILL);
        float[] ends = {0, BARREL, SHAFT, FLIGHT}, fat = {.5f, 1.2f, 3.4f, 3.1f, 1.9f, 1.5f};
        int[] color = {0xff8e959a, dark ? 0xff5b6267 : 0xff6d757a, 0xff2a2f31};
        for (int i = 0; i < 3; i++) {
            float a = ends[i], b = ends[i + 1];
            at(x + ax * a, y + ay * a, z + az * a, ox, oy, q);
            at(x + ax * b, y + ay * b, z + az * b, ox, oy, q2);
            stick(c, fat[2 * i], fat[2 * i + 1], color[i], seen);
            if (i == 1) for (int k = 0; k < 7; k++) {
                // Grooves for the fingers.
                float g = BARREL + 8 + k * 5.5f;
                at(x + ax * g, y + ay * g, z + az * g, ox, oy, q);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(1.1f * q[2]);
                p.setColor(Stuff.clear(0xff23292c, .7f * seen));
                c.drawCircle(q[0], q[1], 3.1f * q[2], p);
                p.setStyle(Paint.Style.FILL);
            }
        }
        // Four flights. Two directions across the dart, and each flight is between them.
        float ux = -ay, uy = ax, ul = (float) Math.hypot(ux, uy);
        ux /= ul;
        uy /= ul;
        float wx = uy * az, wy = -ux * az, wz = ux * ay - uy * ax;
        if (wz < 0) {
            wx = -wx;
            wy = -wy;
            wz = -wz;
        }
        int main = mine ? dark ? 0xff39ab8a : 0xff2a9a7b : dark ? 0xffe2b04a : 0xffefb93f, stripe = mine ? 0xfff3ecdb : 0xff2c3230;
        for (int i = 0; i < 4; i++) {
            double t = roll + i * Math.PI / 2;
            float co = (float) Math.cos(t), si = (float) Math.sin(t), rx = ux * co + wx * si, ry = uy * co + wy * si, rz = wz * si;
            float lit = (-rx * -.60f + rz * .46f) * .30f;
            for (int k = 0; k < 2; k++) {
                float[] shape = k == 0 ? new float[] {FLIGHT, 1, FLIGHT + 9, 17, FLIGHT + 26, 20, LONG, 17, LONG - 3, 1} : new float[] {FLIGHT + 9.5f, 9, FLIGHT + 13, 17.7f, FLIGHT + 19, 18.7f, LONG - 19, 9};
                path.rewind();
                for (int j = 0; j < shape.length; j += 2) {
                    float a = shape[j], o = shape[j + 1];
                    at(x + ax * a + rx * o, y + ay * a + ry * o, z + az * a + rz * o, ox, oy, q);
                    if (j == 0) path.moveTo(q[0], q[1]);
                    else path.lineTo(q[0], q[1]);
                }
                path.close();
                p.setColor(Stuff.clear(Stuff.shade(k == 0 ? main : stripe, clamp(lit, -.4f, .3f)), seen));
                c.drawPath(path, p);
                if (k == 1) continue;
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(Math.max(1, .5f * q[2]));
                p.setColor(Stuff.clear(Stuff.shade(main, -.45f), .8f * seen));
                c.drawPath(path, p);
                p.setStyle(Paint.Style.FILL);
            }
        }
        at(x + ax * (LONG - 4), y + ay * (LONG - 4), z + az * (LONG - 4), ox, oy, q);
        p.setColor(Stuff.clear(0xff1f2425, seen));
        c.drawCircle(q[0], q[1], 1.6f * q[2], p);
        p.setColor(Stuff.clear(0xff9aa3a5, seen));
        c.drawCircle(q[0] - .4f * q[2], q[1] - .5f * q[2], .6f * q[2], p);
    }

    /** From `q` to `q2`, round, with the light on its upper left. */
    private void stick(Canvas c, float a, float b, int color, float seen) {
        float dx = q2[0] - q[0], dy = q2[1] - q[1], l = Math.max(.01f, (float) Math.hypot(dx, dy)), nx = -dy / l, ny = dx / l;
        if (nx * -.6f + ny * -.8f < 0) {
            nx = -nx;
            ny = -ny;
        }
        a *= q[2];
        b *= q2[2];
        float[][] parts = {{-1, 1, 0}, {-1, -.35f, -.38f}, {.10f, .62f, .42f}};
        for (float[] k : parts) {
            path.rewind();
            path.moveTo(q[0] + nx * a * k[0], q[1] + ny * a * k[0]);
            path.lineTo(q[0] + nx * a * k[1], q[1] + ny * a * k[1]);
            path.lineTo(q2[0] + nx * b * k[1], q2[1] + ny * b * k[1]);
            path.lineTo(q2[0] + nx * b * k[0], q2[1] + ny * b * k[0]);
            path.close();
            p.setColor(Stuff.clear(Stuff.shade(color, k[2]), seen));
            c.drawPath(path, p);
        }
        p.setColor(Stuff.clear(Stuff.shade(color, -.12f), seen));
        c.drawCircle(q2[0], q2[1], b, p);
        p.setColor(Stuff.clear(Stuff.shade(color, .25f), seen));
        c.drawCircle(q2[0] - b * .25f, q2[1] - b * .3f, b * .55f, p);
    }

    // -- the hand

    private float restX() { return box.centerX(); }

    private float restY() { return lying() ? box.bottom - 40 * d : box.bottom - Math.min(150 * d, box.height() * .24f); }

    private void hand(Canvas c) {
        if (!turn() && up.at < .01f || phase != REST || sent) return;
        float y = 60, below = (1 - smooth(up.at)) * 190 * d;
        float wantX = restX() + hx, wantY = restY() + hy + below;
        at(0, y, 0, 0, 0, q);
        float ox = wantX - q[0], oy = wantY - q[1];
        Stuff.shadow(c, wantX + 16 * d, wantY + 34 * d, 60 * d, 46 * d, .34f);
        dart(c, 0, y + 90, 26, -.10f - tilt * .28f, -1, -.27f, .62f + tilt * .5f, true, ox, oy, 1);
        // Above the board, where it doesn't cover the dart.
        if (!held && (weak || more == 3 && left == 301)) hint(c, weak && !tapped ? "Flick it faster" : "Flick the dart at the board", box.centerX(), box.top + head() + 8 * d + 15 * sp);
    }

    // -- what it was worth

    private void worth(Canvas c) {
        int points = landed[2] * landed[3];
        float x = px(landed[0] / 8f, FAR), y = py(FAR, landed[1] / 8f);
        if (sum.at < .5f) {
            String t = fell ? "Off the board" : points == 0 ? "0" : landed[3] == 3 ? "3 × " + landed[2] : landed[3] == 2 && landed[2] != 25 ? "2 × " + landed[2] : "" + points;
            boolean good = landed[3] > 1;
            badge(c, t, x + 40 * d, Math.max(box.top + head() + 34 * d, y - 64 * d), pop.at * (1 - clamp(sum.at * 2, 0, 1)), good ? dark ? 0xffe3bd5c : 0xffe9bf55 : points == 0 ? 0xff43464b : FourView.mine(false), good ? 0xff241d08 : -1);
        }
        if (sum.at <= .02f) return;
        int left = now(), had = 0;
        if (whose == ours && more < 3) for (int[] n : darts) had += n[2] * n[3];
        String t = left < 0 ? "Too much" : left == 0 ? "Out" : (had + points) + " points";
        badge(c, t, box.centerX(), py(FAR, 0), sum.at * 1.15f, left < 0 ? 0xff9b3a2c : left == 0 ? dark ? 0xffe3bd5c : 0xffe9bf55 : FourView.mine(false), left == 0 ? 0xff241d08 : -1);
    }

    /** Both, with what is left for them. */
    private void scores(Canvas c) {
        boolean wide = lying(), over = Games.over(e);
        float a = wide ? box.right + 12 * d : box.left + 8 * d, b = wide ? getWidth() - 10 * d : box.right - 8 * d, top = box.top + 8 * d, high = 70 * sp, gap = 8 * d, w = (b - a - gap) / 2;
        for (int i = 0; i < 2; i++) {
            float x = a + i * (w + gap);
            boolean me = i == 0, on = phase == REST ? by == me && !over : ours == me;
            plate(c, x, top, x + w, top + high, 16 * d);
            if (on) {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(2 * d);
                p.setColor(color(R.color.accent));
                c.drawRoundRect(x + d, top + d, x + w - d, top + high - d, 15 * d, 15 * d, p);
                p.setStyle(Paint.Style.FILL);
            }
            int n = me ? left : theirLeft;
            if (landed != null && ours == me) n = now() < 0 ? n : now();
            p.setColor(me ? dark ? 0xff39ab8a : 0xff2a9a7b : dark ? 0xffe2b04a : 0xffefb93f);
            c.drawCircle(x + 17 * d, top + 18 * sp, 4.5f * d, p);
            font(13 * sp, 550, color(R.color.ink), Paint.Align.LEFT);
            text(c, me ? "You" : who, x + 27 * d, top + 18 * sp, w * .55f - 20 * d);
            font(31 * sp, 680, color(R.color.ink), Paint.Align.LEFT);
            text(c, "" + n, x + 13 * d, top + 46 * sp);
            String l = me ? last : theirLast;
            if (on) {
                // The darts that are still in the hand.
                int k = more - (phase == REST ? 0 : 1);
                for (int j = 0; j < 3; j++) small(c, x + w - (17 + j * 13) * d, top + 46 * sp, j < k, me);
            } else if (!l.isEmpty()) {
                font(13 * sp, 550, color(R.color.mid), Paint.Align.RIGHT);
                text(c, l.equals("bust") ? "Too much" : "+" + l, x + w - 13 * d, top + 48 * sp);
            }
        }
    }

    private void small(Canvas c, float x, float y, boolean there, boolean me) {
        int color = there ? me ? dark ? 0xff39ab8a : 0xff2a9a7b : dark ? 0xffe2b04a : 0xffefb93f : Stuff.clear(color(R.color.ink), .16f);
        p.setColor(color);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(1.6f * d);
        c.drawLine(x, y - 12 * d, x, y + 4 * d, p);
        p.setStrokeWidth(3.2f * d);
        c.drawLine(x, y - 6 * d, x, y, p);
        p.setStrokeCap(Paint.Cap.BUTT);
        path.rewind();
        path.moveTo(x, y + 2 * d);
        path.lineTo(x + 4 * d, y + 6 * d);
        path.lineTo(x + 4 * d, y + 12 * d);
        path.lineTo(x, y + 9 * d);
        path.lineTo(x - 4 * d, y + 12 * d);
        path.lineTo(x - 4 * d, y + 6 * d);
        path.close();
        c.drawPath(path, p);
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!ready()) return super.onTouchEvent(m);
        float x = m.getX(), y = m.getY();
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (y < box.top + head() || !box.contains(x, y)) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                follow(m);
                held = true;
                sx = fx = x;
                sy = fy = y;
                feel(false);
            }
            case MotionEvent.ACTION_MOVE -> {
                if (!held) return true;
                follow(m);
                fx = x;
                fy = y;
                hx = x - sx;
                hy = y - sy;
            }
            case MotionEvent.ACTION_UP -> {
                performClick();
                if (held) loose(speed(m));
                held = false;
            }
            default -> held = false;
        }
        wake();
        return true;
    }

    /** It goes where the line of the finger leads, and higher the faster it was. */
    private void loose(float[] v) {
        if (slow(v, 240)) return;
        float x = clamp((fx + v[0] / -v[1] * Math.max(60 * d, fy - py(FAR, 0)) - px(0, FAR)) / s, -330, 330);
        float z = clamp(230 * (float) Math.log(-v[1] / (1300 * d)), -420, 330), far = (float) Math.hypot(FAR, x);
        double flat = far * Math.sqrt(4905 / (far * CLIMB - z)), speed = flat * Math.sqrt(1 + CLIMB * CLIMB);
        int side = (int) Math.round(Math.atan2(x, FAR) * 65536), fast = (int) clamp((float) speed * 4, 20000, 60000);
        send(String.format("%04x%04x", side & 0xffff, fast & 0xffff));
    }

    @Override String say() {
        return "You have " + left + " left, they have " + theirLeft + ". " + (by ? "You throw, with " : "They throw, with ") + more + (more == 1 ? " dart." : " darts.");
    }
}
