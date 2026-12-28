package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;
import java.util.ArrayList;
import java.util.Random;
import org.json.JSONObject;

/** Throwing a ball into cups at the other end of a table. Everything is in millimetres and seen through one camera. */
final class CupsView extends GameView {
    private static final float WIDE = 305, LONG = 2400, HIGH = 118, RIM = 46, FOOT = 31, BALL = 20, HAND = 320, MID = 1950;
    /** Where the camera is, how far it looks down, and how much it sees. */
    private static final float BACK = 900, UP = 1500, DOWN = .65f, LENS = 2.3f;
    /** The part of the picture that a card shows. */
    private static final float CUT = .60f, OVER = .11f;
    private static final float COS = (float) Math.cos(DOWN), SIN = (float) Math.sin(DOWN);
    private static final int REST = 0, FLYING = 1, AFTER = 2;

    private static final class Cup {
        float x, y, tx, ty, drop, gone;
        boolean sinks;
    }

    private static final class Drop { float x, y, z, vx, vy, vz, age; }

    private float w, h, f, midY;
    private Bitmap room, ball;
    /** The cup in the two colors, each as what is behind the ball and what is before it. */
    private Bitmap[] looks;
    private float cupLeft, cupTop, cupScale;
    private final Cup[] cups = new Cup[10];
    private boolean ours = true;
    private int phase, frame, event, left;
    private float time, bx, by, bz, wait, idle;
    private boolean in, sent, here;
    private Step step;
    /** What the numbers above the table count. */
    private JSONObject told = new JSONObject();
    private final Spring zoom = new Spring(38, 12);
    private final ArrayList<Drop> drops = new ArrayList<>();
    private final Random r = new Random();
    /** The finger on the ball. */
    private boolean held;
    private float fx, fy, sx, sy;
    /** Where it was lately: time, x, y. */
    private final ArrayList<float[]> way = new ArrayList<>();
    private long from;

    CupsView(MainActivity on) {
        super(on);
        zoom.set(1);
    }

    /** A shot is worth watching, so only a tap ends it. */
    @Override boolean quick() { return false; }

    @Override float high() { return 1.72f; }

    @Override float cardHigh() { return 1; }

    // -- the camera

    private float depth(float y, float z) { return (y + BACK) * COS - (z - UP) * SIN; }

    private float px(float x, float y, float z) { return w / 2 + x / depth(y, z) * f; }

    private float py(float y, float z) { return midY - ((y + BACK) * SIN + (z - UP) * COS) / depth(y, z) * f; }

    /** The part that a card shows is around the cups. */
    @Override RectF core() {
        float s = getWidth() * CUT;
        return new RectF((getWidth() - s) / 2, getWidth() * OVER, (getWidth() + s) / 2, getWidth() * OVER + s);
    }

    @Override void fit(float w, float h) {
        // A card is a piece of the whole picture.
        this.w = live ? w : w / CUT;
        this.h = this.w * high();
        f = LENS * this.w;
        midY = this.w * .76f;
        room = Stuff.kept("table" + (int) w + dark + live, this::room);
        ball = Stuff.kept("ball" + (int) this.w, () -> {
            int s = Math.round(this.w * .085f);
            return Stuff.round("pingpong", s, 0xfffbf8f1, .35f, r -> -r / (float) Math.sqrt(1.02f - r * r));
        });
        looks = new Bitmap[4];
        cupScale = live ? 1.3f : 1;
        for (int i = 0; i < 2; i++) {
            int k = i;
            looks[2 * i] = Stuff.kept("cup" + (int) w + live + dark + i + "b", () -> cup(k == 0 ? FourView.mine(dark) : dark ? 0xffe9e4d9 : 0xff43464b, false));
            looks[2 * i + 1] = Stuff.kept("cup" + (int) w + live + dark + i + "f", () -> cup(k == 0 ? FourView.mine(dark) : dark ? 0xffe9e4d9 : 0xff43464b, true));
        }
        float s = f / depth(MID, 0);
        cupLeft = -s * 56;
        cupTop = -s * 150;
    }

    private Bitmap room() {
        int bw = Math.round(w), bh = Math.round(h);
        Bitmap b = Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        if (!live) c.drawColor(dark ? 0xff202121 : 0xffe4e5e2);
        Path top = new Path();
        top.moveTo(px(-WIDE, 0, 0), py(0, 0));
        top.lineTo(px(-WIDE, LONG, 0), py(LONG, 0));
        top.lineTo(px(WIDE, LONG, 0), py(LONG, 0));
        top.lineTo(px(WIDE, 0, 0), py(0, 0));
        top.close();
        q.setColor(dark ? 0xb3000000 : 0x4d000000);
        q.setMaskFilter(new BlurMaskFilter(w * .035f, BlurMaskFilter.Blur.NORMAL));
        c.save();
        c.translate(w * .012f, w * .035f);
        c.drawPath(top, q);
        c.restore();
        q.setMaskFilter(null);
        // The table seen from straight above, and then laid down.
        int tw = Math.round(w * .5f), th = Math.round(w * 1.5f);
        Bitmap flat = Bitmap.createBitmap(tw, th, Bitmap.Config.ARGB_8888);
        Canvas t = new Canvas(flat);
        q.setColor(-1);
        t.drawBitmap(Stuff.wood(tw, th, dark ? 0xff5a524a : 0xffdccdb0, 17, d), null, new RectF(0, 0, tw, th), q);
        float mm = tw / (2 * WIDE), mh = th / LONG;
        q.setColor(dark ? 0x40000000 : 0x2e5c4a2c);
        for (int i = 1; i < 5; i++) t.drawRect(tw * i / 5f - mm * 1.5f, 0, tw * i / 5f + mm * 1.5f, th, q);
        q.setStyle(Paint.Style.STROKE);
        q.setStrokeWidth(mm * 9);
        q.setColor(Stuff.clear(-1, dark ? .30f : .80f));
        t.drawRect(mm * 22, mh * 22, tw - mm * 22, th - mh * 22, q);
        t.drawLine(mm * 22, th / 2f, tw - mm * 22, th / 2f, q);
        q.setStyle(Paint.Style.FILL);
        q.setShader(new LinearGradient(0, 0, tw, th, new int[] {Stuff.clear(-1, dark ? .05f : .22f), 0, Stuff.clear(0, dark ? .3f : .12f)}, null, Shader.TileMode.CLAMP));
        t.drawRect(0, 0, tw, th, q);
        q.setShader(null);
        Matrix m = new Matrix();
        m.setPolyToPoly(new float[] {0, 0, tw, 0, tw, th, 0, th}, 0, new float[] {px(-WIDE, LONG, 0), py(LONG, 0), px(WIDE, LONG, 0), py(LONG, 0),
            px(WIDE, 0, 0), py(0, 0), px(-WIDE, 0, 0), py(0, 0)}, 0, 4);
        q.setColor(-1);
        c.drawBitmap(flat, m, q);
        // Its edge on our side.
        Path e = new Path();
        e.moveTo(px(-WIDE, 0, 0), py(0, 0));
        e.lineTo(px(WIDE, 0, 0), py(0, 0));
        e.lineTo(px(WIDE, 0, -45), py(0, -45));
        e.lineTo(px(-WIDE, 0, -45), py(0, -45));
        e.close();
        q.setColor(dark ? 0xff39342f : 0xffb5a588);
        c.drawPath(e, q);
        q.setColor(Stuff.clear(-1, dark ? .18f : .55f));
        c.drawRect(px(-WIDE, 0, 0), py(0, 0) - d * .6f, px(WIDE, 0, 0), py(0, 0) + d * .6f, q);
        return b;
    }

    /** One cup, found by following the light back from the eye. It stands in the middle, and looks almost the same elsewhere. */
    private Bitmap cup(int color, boolean before) {
        float s = f / depth(MID, 0) * cupScale;
        int bw = Math.round(s * 112), bh = Math.round(s * 185);
        int[] px = new int[bw * bh];
        float ou = (px(0, MID, 0) - w / 2) / f, ov = (py(MID, 0) - midY) / f;
        for (int y = 0; y < bh; y++)
            for (int x = 0; x < bw; x++) {
                float a = 0, sr = 0, sg = 0, sb = 0;
                for (int q = 0; q < 4; q++) {
                    float u = ou + (x + .25f + .5f * (q % 2) - bw / 2f) / (cupScale * f), v = ov + (y + .25f + .5f * (q / 2) - s * 150) / (cupScale * f);
                    int got = look(u, v, color, before);
                    if (got == 0) continue;
                    a++;
                    sr += got >> 16 & 255;
                    sg += got >> 8 & 255;
                    sb += got & 255;
                }
                if (a > 0) Stuff.put(px, y * bw + x, sr / a, sg / a, sb / a, a / 4);
            }
        return Stuff.of(px, bw, bh);
    }

    private static int look(float u, float v, int color, boolean before) {
        // The way of the light: to the side, along the table, and up.
        float dx = u, dy = COS - v * SIN, dz = -SIN - v * COS;
        float ex = 0, ey = -BACK - MID, ez = UP;
        float t = (HIGH - ez) / dz, x = ex + dx * t, y = ey + dy * t, r = (float) Math.sqrt(x * x + y * y);
        if (r >= RIM - 3 && r <= RIM + 2.5f) {
            if (y < 0 != before) return 0;
            float n = (r - RIM + .3f) / 2.8f;
            return facing(Stuff.shade(color, .42f), x / r * n, y / r * n, .9f, .8f, 1);
        }
        float m = (RIM - FOOT) / HIGH;
        if (r < RIM - 3) {
            if (before) return 0;
            // The water inside, or the wall behind it.
            float full = 66, tw = (full - ez) / dz, wx = ex + dx * tw, wy = ey + dy * tw, wr = (float) Math.sqrt(wx * wx + wy * wy), at = FOOT + m * full - 2;
            if (wr < at) {
                float edge = GameView.clamp((at - wr) / 5, 0, 1);
                int water = Stuff.blend(0xff4d8d92, 0xffa9d3d1, .35f + .5f * GameView.clamp(-wx * .012f + wy * .014f + .4f, 0, 1));
                return Stuff.shade(water, -.30f * (1 - edge)) | 0xff000000;
            }
            float hit = cone(dx, dy, dz, ex, ey, ez, FOOT - 2, m, true), z = ez + dz * hit;
            float ix = ex + dx * hit, iy = ey + dy * hit, ir = (float) Math.sqrt(ix * ix + iy * iy);
            return facing(Stuff.shade(color, -.18f - .30f * (1 - z / HIGH)), -ix / ir, -iy / ir, .1f, .2f, 1);
        }
        if (!before) return 0;
        float hit = cone(dx, dy, dz, ex, ey, ez, FOOT, m, false);
        if (hit <= 0) return 0;
        float z = ez + dz * hit, ox = ex + dx * hit, oy = ey + dy * hit, or = (float) Math.sqrt(ox * ox + oy * oy);
        if (z < 0 || z > HIGH) return 0;
        float ring = Math.min(Math.abs(z - 88), Math.abs(z - 30)), up = -.12f + (ring < 3 ? (z > 60 ? z - 88 : z - 30) * .22f : 0);
        return facing(color, ox / or, oy / or, up, .7f, .78f + .22f * GameView.clamp(z / 45, 0, 1));
    }

    /** Where it meets a cone that gets wider upwards. */
    private static float cone(float dx, float dy, float dz, float ex, float ey, float ez, float foot, float m, boolean far) {
        float r = foot + m * ez, s = m * dz, a = dx * dx + dy * dy - s * s, b = ex * dx + ey * dy - r * s, c = ex * ex + ey * ey - r * r, q = b * b - a * c;
        if (q < 0) return -1;
        float w = (float) Math.sqrt(q);
        return far ? (-b + w) / a : (-b - w) / a;
    }

    /** Colors a place that faces this way in the room. */
    private static int facing(int color, float x, float y, float z, float gloss, float dim) {
        return Stuff.lit(color, x, -(y * SIN + z * COS), -(y * COS - z * SIN), gloss, dim, 1);
    }

    // -- the game

    private void rack(JSONObject v, boolean mine, boolean anew) {
        boolean other = ours != mine;
        ours = mine;
        String[] all = v.optString(mine ? "mine" : "theirs").split(" ");
        boolean[] is = new boolean[10];
        for (String s : all) {
            if (s.isEmpty()) continue;
            String[] p = s.split(",");
            int i = Integer.parseInt(p[0]);
            is[i] = true;
            float x = Integer.parseInt(p[1]), y = Integer.parseInt(p[2]);
            if (cups[i] == null || other || cups[i].sinks) {
                cups[i] = new Cup();
                cups[i].x = x;
                cups[i].y = y;
                cups[i].drop = live && Look.moves() && (anew || other) ? 1 + i * .12f : 0;
            }
            cups[i].tx = x;
            cups[i].ty = y;
        }
        for (int i = 0; i < 10; i++) if (!is[i]) cups[i] = null;
    }

    @Override void rest() {
        phase = REST;
        step = null;
        told = v;
        sent = held = false;
        boolean mine = Games.over(e) ? !e.optString("end").equals("lost") : v.optString("by").equals("me");
        rack(v, mine, false);
        left = Integer.parseInt(v.optString("left", "0"));
        here = turn();
        home();
        zoom.to = 1;
        if (!live) zoom.set(1);
    }

    /** The ball waits before us. */
    private void home() {
        bx = by = 0;
        bz = HAND;
    }

    @Override boolean shown(Step s) { return s.track == null; }

    @Override void go(Step s) {
        step = s;
        told = s.before;
        rack(s.before, s.mine, false);
        left = Integer.parseInt(s.before.optString("left", "0"));
        frame = event = 0;
        time = sent ? 0 : -.45f;
        in = false;
        here = true;
        phase = FLYING;
        home();
        if (sent) sound(Tones.WHOOSH, .5f, 1);
    }

    @Override boolean tick(float dt) {
        idle += dt;
        boolean more = zoom.tick(dt);
        for (int i = 0; i < 10; i++) {
            Cup c = cups[i];
            if (c == null) continue;
            if (c.drop > 0) {
                boolean was = c.drop > .001f;
                c.drop = Math.max(0, c.drop - dt / .22f);
                if (was && c.drop == 0) sound(Tones.CUP, .16f, .9f + .02f * i);
                more = true;
            }
            if (Math.abs(c.tx - c.x) + Math.abs(c.ty - c.y) > .5f) {
                float k = Math.min(1, dt * 9);
                c.x += (c.tx - c.x) * k;
                c.y += (c.ty - c.y) * k;
                more = true;
            }
            if (c.sinks && c.gone < 1) {
                c.gone = Math.min(1, c.gone + dt / .42f);
                more = true;
            }
        }
        for (int i = drops.size() - 1; i >= 0; i--) {
            Drop q = drops.get(i);
            q.age += dt;
            q.vz -= 3800 * dt;
            q.x += q.vx * dt;
            q.y += q.vy * dt;
            q.z += q.vz * dt;
            if (q.age > .6f || q.z < 0) drops.remove(i);
            more = true;
        }
        if (phase == FLYING) {
            fly(dt);
            return true;
        }
        if (phase == AFTER) {
            wait -= dt;
            if (wait < 0) {
                phase = REST;
                sent = false;
                ended();
            }
            return true;
        }
        return more || live && here && turn() && Look.moves() && !held || !drops.isEmpty();
    }

    private void fly(float dt) {
        float was = time;
        time += dt;
        if (time < 0) return;
        if (was < 0) sound(Tones.WHOOSH, .5f, 1);
        Step.Track t = step.track;
        bx = t.between(time, 0, 0) / 8;
        by = t.between(time, 0, 1) / 8;
        bz = t.between(time, 0, 2) / 8;
        zoom.to = live && by > 700 ? 1.32f : 1;
        while (event < t.events.length && t.events[event][0] <= time * 128) {
            int[] e = t.events[event++];
            float hard = e[4] / 255f;
            if (e[1] == Step.Track.CUP) sound(Tones.CUP, .25f + hard, .94f + .02f * e[2]);
            else if (e[1] == Step.Track.TABLE) sound(Tones.TABLE, .12f + hard * 1.6f, 1.15f);
            else if (e[1] == Step.Track.IN) {
                in = true;
                sound(Tones.IN, .9f, 1);
                feel(true);
                Cup c = cups[e[2]];
                if (c != null) {
                    c.sinks = true;
                    c.gone = -1.1f;
                    for (int i = 0; i < 18; i++) {
                        Drop q = new Drop();
                        float a = r.nextFloat() * 6.28f, s = 60 + r.nextFloat() * 160;
                        q.x = c.x;
                        q.y = c.y;
                        q.z = 95;
                        q.vx = (float) Math.cos(a) * s;
                        q.vy = (float) Math.sin(a) * s;
                        q.vz = 500 + r.nextFloat() * 700;
                        drops.add(q);
                    }
                }
            }
        }
        if (time > t.seconds()) {
            here = false;
            phase = AFTER;
            wait = in ? 1.0f : .35f;
        }
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (room == null) return;
        c.save();
        if (!live) {
            c.translate(-w * (1 - CUT) / 2, -w * OVER);
        }
        float z = zoom.at, cx = w / 2, cy = py(MID, 60);
        c.save();
        // Coming closer must not cover the words under the table.
        if (live) c.clipRect(-w, -w, 2 * w, h);
        c.scale(z, z, cx, cy);
        boolean behind = here && by > LONG && bz < BALL;
        if (behind) ball(c);
        p.setColor(-1);
        c.drawBitmap(room, 0, 0, p);
        // First the shadows, then from the far end to ours.
        for (Cup q : cups) if (q != null) shade(c, q);
        float sy = Math.max(by, 70);
        boolean over = here && (phase != REST || turn()) && Math.abs(bx) < WIDE && by < LONG && bz > 0;
        if (over) {
            float k = f / depth(sy, 0), up = clamp(bz / 700, 0, 1), s = BALL * k * (1.15f + 1.5f * up);
            Stuff.shadow(c, px(bx + bz * .10f, sy, 0), py(sy - bz * .05f, 0), s, s * .62f, .55f * (1 - .75f * up));
        }
        boolean drawn = behind || !here;
        for (int n = 0; n < 10; n++) {
            Cup far = null;
            for (Cup q : cups) if (q != null && !done.contains(q) && (far == null || q.y > far.y || q.y == far.y && q.x < far.x)) far = q;
            if (far == null) break;
            done.add(far);
            boolean inside = far.sinks && (phase == FLYING || phase == AFTER) && in;
            if (!drawn && !inside && by > far.y) {
                ball(c);
                drawn = true;
            }
            cup(c, far, 0);
            if (inside && here && !drawn) {
                ball(c);
                drawn = true;
            }
            cup(c, far, 1);
        }
        done.clear();
        for (Drop q : drops) {
            p.setColor(Stuff.clear(dark ? 0xffbfe3e0 : 0xff8fc4c2, 1 - q.age / .6f));
            c.drawCircle(px(q.x, q.y, q.z), py(q.y, q.z), f / depth(q.y, q.z) * 3.4f, p);
        }
        boolean spare = left > 1 && (phase == REST ? turn() : true) && live;
        if (spare) {
            float a = px(150, 60, BALL), b = py(60, BALL), s = BALL * f / depth(60, BALL);
            Stuff.shadow(c, a + s * .3f, b + s * .8f, s * 1.2f, s * .7f, .5f);
            c.drawBitmap(ball, null, new RectF(a - s, b - s, a + s, b + s), white());
        }
        if (!drawn) ball(c);
        c.restore();
        if (live) counts(c);
        c.restore();
    }

    private final ArrayList<Cup> done = new ArrayList<>();

    private Paint white() {
        p.setColor(-1);
        return p;
    }

    private void ball(Canvas c) {
        float x = bx, y = by, z = bz;
        if (phase == REST) {
            if (!turn()) return;
            z += (float) Math.sin(idle * 2.2f) * 5;
        }
        if (phase == FLYING && time < 0) z -= 30 * smooth((time + .45f) / .35f);
        float s = BALL * f / depth(y, z), a = px(x, y, z), b = py(y, z);
        if (held) {
            a += (fx - sx) * .35f;
            b += (fy - sy) * .35f;
        }
        p.setColor(-1);
        float seen = bz < -300 ? clamp(1 + (bz + 300) / 400, 0, 1) : 1;
        p.setAlpha((int) (255 * seen));
        c.drawBitmap(ball, null, new RectF(a - s, b - s, a + s, b + s), p);
        p.setAlpha(255);
    }

    private void shade(Canvas c, Cup q) {
        float seen = q.sinks ? 1 - smooth(q.gone) : 1 - clamp(q.drop, 0, 1) * .8f, k = f / depth(q.y, 0);
        Stuff.shadow(c, px(q.x + 26, q.y, 0), py(q.y - 6, 0), 74 * k, 44 * k, .5f * seen);
        Stuff.shadow(c, px(q.x + 4, q.y, 0), py(q.y, 0), 44 * k, 28 * k, .7f * seen);
    }

    /** The back or the front of a cup. */
    private void cup(Canvas c, Cup q, int before) {
        float g = q.sinks ? clamp(q.gone, 0, 1) : 0, up = q.sinks ? 130 * g * g : 210 * smooth(q.drop) * (q.drop > 0 ? 1 : 0);
        float seen = q.sinks ? 1 - smooth(g) : 1 - clamp(q.drop - .3f, 0, 1);
        if (seen <= 0) return;
        float k = depth(MID, 0) / depth(q.y, up), x = px(q.x, q.y, up), y = py(q.y, up);
        Bitmap b = looks[(ours ? 0 : 2) + before];
        p.setColor(-1);
        p.setAlpha((int) (255 * seen));
        float a = x + cupLeft * k, t = y + cupTop * k;
        c.drawBitmap(b, null, new RectF(a, t, a + b.getWidth() / cupScale * k, t + b.getHeight() / cupScale * k), p);
        p.setAlpha(255);
    }

    /** The cups that both still have to clear, as small as they can be. */
    private void counts(Canvas c) {
        float s = w * .0135f;
        for (int side = 0; side < 2; side++) {
            String all = told.optString(side == 0 ? "mine" : "theirs");
            int n = all.isEmpty() ? 0 : all.split(" ").length, k = 0;
            if (in && step != null && ours == (side == 0)) n--;
            float x = side == 0 ? s * 1.4f : w - s * 1.4f - 9 * s * 2.6f, y = s * 1.8f;
            for (int i = 0; i < 10; i++) {
                p.setColor(k++ < n ? side == 0 ? FourView.mine(dark) : dark ? 0xffe9e4d9 : 0xff43464b : Stuff.clear(color(R.color.ink), .12f));
                c.drawCircle(x + i * s * 2.6f, y, s, p);
            }
            p.setColor(color(R.color.mid));
            p.setTextSize(13.5f * d);
            p.setTextAlign(side == 0 ? Paint.Align.LEFT : Paint.Align.RIGHT);
            c.drawText(side == 0 ? "You have " + n + " to go" : "They have " + n + " to go", side == 0 ? s * .4f : w - s * .4f, y + s * 1.6f + 14 * d, p);
            p.setTextAlign(Paint.Align.LEFT);
        }
    }

    // -- the throw

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || phase != REST || sent) return super.onTouchEvent(m);
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (m.getY() < h * .55f) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                held = true;
                sx = fx = m.getX();
                sy = fy = m.getY();
                way.clear();
                from = m.getEventTime();
                follow(m);
                feel(false);
            }
            case MotionEvent.ACTION_MOVE -> {
                follow(m);
                fx = m.getX();
                fy = m.getY();
            }
            case MotionEvent.ACTION_UP -> {
                performClick();
                held = false;
                float[] v = speed(m.getEventTime() - from);
                float vx = v[0], vy = -v[1];
                if (vy > h * .28f && sy - m.getY() > 24 * d) aim(vx, vy);
            }
            default -> held = false;
        }
        wake();
        return true;
    }

    private void follow(MotionEvent m) {
        for (int i = 0; i < m.getHistorySize(); i++) way.add(new float[] {m.getHistoricalEventTime(i) - from, m.getHistoricalX(i), m.getHistoricalY(i)});
        way.add(new float[] {m.getEventTime() - from, m.getX(), m.getY()});
    }

    /** How fast the finger was over its last tenth of a second. A phone that is busy tells it late, so a short gap is no stop. */
    private float[] speed(float now) {
        float[] z = way.get(way.size() - 1), a = z;
        if (now - z[0] > 160) return new float[2];
        for (int i = way.size() - 2; i >= 0 && z[0] - a[0] < 100; i--) a = way.get(i);
        float t = Math.max(8, z[0] - a[0]) / 1000;
        return new float[] {(z[1] - a[1]) / t, (z[2] - a[2]) / t};
    }

    /** From how fast and where the finger went to a throw. It helps a little towards the nearest cup. */
    private void aim(float vx, float vy) {
        float far = 1960 + 560 * (float) Math.log(vy / h / 1.45f);
        far = clamp(far, 700, 2900);
        // The ball follows the line that the finger drew on the glass.
        float over = py(0, HAND) - py(far, HIGH), x = vx / vy * over * depth(far, HIGH) / f;
        Cup near = null;
        float least = 125;
        for (Cup c : cups) {
            if (c == null || c.sinks) continue;
            float off = (float) Math.hypot(c.tx - x, c.ty - far);
            if (off < least) {
                least = off;
                near = c;
            }
        }
        if (near != null) {
            x = mix(x, near.tx, .5f);
            far = mix(far, near.ty, .5f);
        }
        int turn = (int) clamp((float) Math.atan2(x, far) * 65536, -16000, 16000), way = (int) clamp((float) Math.hypot(x, far) * 16, 8000, 48000);
        sent = true;
        out.accept(Games.hex(turn >> 8, turn, way >> 8, way));
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override String say() {
        String a = v.optString("mine"), b = v.optString("theirs");
        return "You have " + (a.isEmpty() ? 0 : a.split(" ").length) + " cups to go, they have " + (b.isEmpty() ? 0 : b.split(" ").length) + ".";
    }
}
