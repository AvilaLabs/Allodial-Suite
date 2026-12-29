package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;
import android.view.View;
import java.util.ArrayList;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * A hoop that slides along a rail, and a ball that comes back at once. Everything is in millimetres: x from the middle of the hall, y
 * away from the hand, z up from the floor.
 */
final class BasketView extends FlickView {
    private static final float AWAY = 3600, HIGH = 3050, RIM = 229, BALL = 120, BEHIND = 380, WALL = 5600, HAND = 1700, BACK = 2200, EYE = 1962;
    private static final int GAP = 112, TURNS = 24;
    /** How long it is counted down before the clock runs. */
    private static final int LEAD = 3000;

    /** One that is in the air, or was. */
    private static final class Ball {
        int at, seen;
        float x, dx, dy, spin;
        Step.Track track;
        float x0, y0, z0;
        boolean there;
    }

    private String stage = "";
    private long began, time = 45000;
    private float[][] path_ = {};
    private int[] places = {};
    /** The points of every throw, for us and for them. */
    private final ArrayList<Integer> mine = new ArrayList<>(), theirs = new ArrayList<>();
    private int last = -GAP, thrown;
    private final ArrayList<Ball> air = new ArrayList<>();
    private boolean closed, starting;
    private float asked, count = 1, hoop;
    private int tolled = 99;

    private Bitmap wall, board;
    private Bitmap[] balls;
    private float s, f, mx, my;
    private final Spring pop = new Spring(260, 17), swing = new Spring(120, 5), drop = new Spring(260, 9), ring = new Spring(900, 14), panel = new Spring(150, 22);
    private int popped;
    private float popAge = 9;
    private boolean held;
    private float hx, hy, fx, fy, sx, sy, idle;
    private Ball inNet;

    private final Path path = new Path();
    private final RectF r = new RectF();

    BasketView(MainActivity on) { super(on); }

    // -- the eye

    private void see() {
        float w = box.width(), h = box.height();
        if (!live) {
            f = w * 3.3f;
            mx = box.centerX();
            my = box.top + h * .46f + (HIGH - EYE) / (AWAY + BACK) * f;
            return;
        }
        f = Math.min(w * 2.593f, h * 1.694f);
        mx = box.centerX();
        my = box.top + h * .31f + (HIGH - EYE) / (AWAY + BACK) * f;
    }

    private float px(float x, float y) { return mx + x / Math.max(300, y + BACK) * f; }

    private float py(float y, float z) { return my - (z - EYE) / Math.max(300, y + BACK) * f; }

    private float at(float y) { return f / Math.max(300, y + BACK); }

    @Override RectF core() {
        lay();
        see();
        float b = f / 3.3f / 2, x = px(0, AWAY), y = py(AWAY, HIGH);
        return new RectF(x - b, y - b * .92f, x + b, y + b * 1.08f);
    }

    @Override int[] colors() { return dark ? new int[] {0xff4b483f, 0xff4b483f, 0xff17392f, 0xff112b24} : new int[] {0xffcfc7b4, 0xffcfc7b4, 0xff24604f, 0xff1d4f42}; }

    // -- what is made once

    @Override void fit(float w, float h) {
        float bw = boxWide(w, h);
        int n = Math.round(live ? Math.min(230, Math.min(bw, h) * .23f) : bw * .16f);
        balls = new Bitmap[TURNS];
        for (int i = 0; i < TURNS; i++) {
            int k = i;
            balls[i] = Stuff.kept("basket-ball" + n + "," + i + dark, () -> ball(n, (float) (k * Math.PI / TURNS)));
        }
        wall = Stuff.kept("basket-wall" + dark, () -> wall(540, 900));
        board = Stuff.kept("basket-board" + dark, () -> board(620, 425));
    }

    /** Leather in two colors, turned by `a` around the axis from left to right. */
    private Bitmap ball(int n, float a) {
        int[] px = new int[n * n];
        float m = n / 2f, one = 1 / m;
        float ca = (float) Math.cos(a), sa = (float) Math.sin(a);
        int green = dark ? 0xff1f7d65 : 0xff1a7a61, cream = dark ? 0xffe2d5b6 : 0xfff0e4c8;
        Stuff.rows(n, y -> {
            for (int x = 0; x < n; x++) {
                float u = (x + .5f - m) * one, v = (y + .5f - m) * one, q = u * u + v * v;
                if (q > 1.04f) continue;
                float w = (float) Math.sqrt(Math.max(0, 1 - q));
                // Tilted a little to the side, so that no seam is quite straight.
                float u1 = u * .966f - v * .259f, v1 = u * .259f + v * .966f;
                float b = v1 * ca - w * sa, g = v1 * sa + w * ca;
                float bend = .44f + .30f * b * b, side = Math.abs(u1) - bend;
                float seam = Math.min(Math.min(Math.abs(b), Math.abs(g)), Math.min(Math.abs(u1), Math.abs(side) * .9f));
                boolean odd = (b > 0) ^ (g > 0) ^ (u1 > 0) ^ side > 0;
                int c = odd ? green : cream;
                float grain = Stuff.noise(u1 * 34 + 50, b * 34 + g * 21 + 50) - .5f;
                float in = clamp((.030f - seam) / one * .5f + .5f, 0, 1);
                c = Stuff.blend(c, 0xff16211e, in);
                float far = (float) Math.sqrt(q);
                c = Stuff.lit(c, u + grain * .10f, v + grain * .10f, Math.max(.05f, w), .32f, 1 - .22f * smooth((far - .72f) / .28f), clamp((1 - far) * m + .5f, 0, 1));
                px[y * n + x] = c;
            }
        });
        return Stuff.of(px, n, n);
    }

    /** A wall of large painted stones, 4,200 mm wide. */
    private Bitmap wall(int w, int h) {
        int[] px = new int[w * h];
        int up = dark ? 0xff24433b : 0xffe7dec9, low = dark ? 0xff16332b : 0xff2c7562;
        Stuff.rows(h, y -> {
            for (int x = 0; x < w; x++) {
                float a = x * 4200f / w, b = y * 7000f / h, row = b / 200;
                int j = (int) row;
                float col = (a + (j % 2) * 210) / 420;
                float eu = Math.min(col % 1, 1 - col % 1) * 420, ev = Math.min(row % 1, 1 - row % 1) * 200, edge = Math.min(eu, ev);
                float k = edge < 14 ? 1 - edge / 14 : 0;
                float nx = eu < ev && edge < 14 ? (col % 1 < .5f ? -1 : 1) * k * .55f : 0, ny = ev <= eu && edge < 14 ? (row % 1 < .5f ? -1 : 1) * k * .55f : 0;
                float stone = Stuff.noise((int) col * 3.7f + j * 1.9f, j * 5.1f) - .5f, rough = Stuff.noise(a * .05f, b * .05f) - .5f + (Stuff.noise(a * .3f, b * .3f) - .5f) * .5f;
                int paint = b > 3900 ? low : up;
                if (Math.abs(b - 3900) < 34) paint = dark ? 0xffb9a77c : 0xffd9b45a;
                px[y * w + x] = Stuff.lit(paint, nx + rough * .10f, ny + rough * .10f, 1, .06f, 1 + stone * .06f - k * .12f, 1);
            }
        });
        return Stuff.of(px, w, h);
    }

    /** 1,240 by 850 mm. */
    private Bitmap board(int w, int h) {
        int[] px = new int[w * h];
        float mm = 1240f / w;
        int white = dark ? 0xffd5d3c8 : 0xfff6f3ea, green = dark ? 0xff1f7a62 : 0xff17705a;
        Stuff.rows(h, y -> {
            for (int x = 0; x < w; x++) {
                float a = Math.abs((x + .5f) * mm - 620), b = (y + .5f) * mm;
                float edge = Math.min(620 - a, Math.min(b, 850 - b)), cx = Math.max(0, a - 570), cy = Math.max(0, Math.abs(b - 425) - 375);
                float corner = 50 - (float) Math.hypot(cx, cy);
                if (corner < -mm) continue;
                edge = Math.min(edge, corner);
                float ia = Math.abs(a - 295), ib = Math.abs(b - 470);
                boolean square = a < 312 && b > 292 && b < 712 && (a > 268 || b < 336 || b > 668);
                int c = edge < 42 || square ? green : white;
                // The seam of the frame, and what the ball has left on it.
                float n = Stuff.noise(a * .02f + 3, b * .02f) - .5f, slope = edge < 10 ? 1 - edge / 10 : 0;
                float nx = ((x + .5f) * mm > 620 ? 1 : -1) * (620 - a < Math.min(b, 850 - b) ? slope : 0), ny = (b < 425 ? -1 : 1) * (620 - a >= Math.min(b, 850 - b) ? slope : 0);
                c = Stuff.lit(c, nx * .8f + n * .03f, ny * .8f + (b - 425) / 425 * .10f, 1, .22f, 1 + n * .05f, clamp(corner / mm + .5f, 0, 1));
                px[y * w + x] = c;
            }
        });
        return Stuff.of(px, w, h);
    }

    // -- the round

    private static void points(String all, ArrayList<Integer> to) {
        to.clear();
        for (String one : all.isEmpty() ? new String[0] : all.split(" ")) to.add(Integer.parseInt(one.substring(one.lastIndexOf(',') + 1)));
    }

    private static int sum(ArrayList<Integer> all) {
        int n = 0;
        for (int i : all) n += i;
        return n;
    }

    private String id = "";

    private void read(JSONObject v) {
        String was = stage;
        stage = v.optString("phase", "mix");
        time = v.optLong("time", 45000);
        String offs = v.optString("places");
        places = offs.isEmpty() ? new int[0] : java.util.Arrays.stream(offs.split(" ")).mapToInt(Integer::parseInt).toArray();
        String[] parts = v.optString("path").split(" ");
        path_ = new float[parts.length][];
        for (int i = 0; i < parts.length; i++) {
            String[] n = parts[i].split(",");
            path_[i] = n.length < 3 ? new float[] {1e9f, 1, 0} : new float[] {Float.parseFloat(n[0]), Float.parseFloat(n[1]), Float.parseFloat(n[2])};
        }
        boolean same = id.equals(e.optString("id"));
        id = e.optString("id");
        if (!same || !stage.equals("play") && !stage.equals(was)) {
            air.clear();
            closed = false;
            tolled = 99;
        }
        if (stage.equals("play")) {
            if (was.equals("play") && same) return;
            began = Long.parseLong(v.optString("began", "0"));
            points(v.optString("found"), mine);
            thrown = mine.size();
            String[] all = v.optString("found").split(" ");
            last = thrown == 0 ? -GAP : Integer.parseInt(all[all.length - 1].split(",")[0]);
            theirs.clear();
        } else {
            points(v.optString("mine"), mine);
            points(v.optString("theirs"), theirs);
        }
    }

    @Override void rest() {
        String was = stage, one = id;
        boolean more = !air.isEmpty() && stage.equals("play");
        super.rest();
        read(v);
        if (!more) {
            held = false;
            hx = hy = 0;
        }
        starting = false;
        boolean lists = live && (stage.equals("wait") || stage.equals("show") || Games.over(e));
        panel.to = lists ? 1 : 0;
        if (!one.equals(id) || !Look.moves() || getWidth() == 0) panel.set(panel.to);
        if (Games.over(e) && !was.equals("over")) count = Look.moves() && live ? 0 : 1;
        changed.run();
    }

    /** Nobody watches the whole round of somebody else, only the little drawing in the list of games plays. */
    @Override boolean shown(Step s) { return !e.has("all"); }

    @Override void launch(Step s) {
        read(s.before);
        mine.clear();
    }

    @Override void happens(int what, int a, int b, float hard) { hit(what, b, hard); }

    @Override float linger() { return .6f; }

    @Override boolean alone() { return stage.equals("play") && !Games.over(e); }

    private boolean ready() { return live && alone() && !closed && clock() >= -300 && clock() < time; }

    /** Milliseconds since the clock began to run. */
    private long clock() { return System.currentTimeMillis() - began; }

    private float hoop(float ms) {
        float[] now = null;
        for (float[] k : path_) if (ms >= k[0]) now = k;
        return now == null ? 0 : now[2] * (float) Math.sin((ms - now[0]) / now[1] * 2 * Math.PI);
    }

    @Override void fly(Step.Track t) {
        for (Ball b : air) if (b.track == null) {
            b.track = t;
            return;
        }
    }

    private void hit(int what, int points, float hard) {
        switch (what) {
            case Step.Track.CUP -> {
                sound(Tones.RIM, .25f + .6f * hard, 1);
                ring.speed -= 40 + 160 * hard;
                feel(false);
            }
            case Step.Track.CUSHION -> sound(Tones.THUMP, .3f + .6f * hard, 1.5f);
            case Step.Track.TABLE -> sound(Tones.BOUNCE, .12f + .3f * hard, 1);
            case Step.Track.IN -> {
                sound(Tones.SWISH, .8f, 1);
                if (points == 3) sound(Tones.FOUND, .5f, 1.12f);
                feel(true);
                drop.speed += 1500;
                popped = points;
                popAge = 0;
                pop.set(0);
                pop.to = 1;
                mine.add(points);
            }
            default -> { }
        }
    }

    @Override boolean moves(float dt) {
        boolean more = pop.tick(dt) | swing.tick(dt) | drop.tick(dt) | ring.tick(dt) | panel.tick(dt);
        popAge += dt;
        if (popAge > .75f && pop.to == 1) pop.to = 0;
        if (count < 1) {
            count = Math.min(1, count + dt / 1.1f);
            more = true;
        }
        if (!live) {
            return more;
        }
        if (!alone()) {
            hoop += -hoop * Math.min(1, dt * 5);
            return more | Math.abs(hoop) > .5f;
        }
        idle += real;
        long ms = clock();
        hoop = hoop(Math.min(ms, time + 1800));
        for (int i = air.size() - 1; i >= 0; i--) {
            Ball b = air.get(i);
            float t = ms * .128f - b.at;
            if (b.track == null) {
                // The rules didn't answer. That never takes so long.
                if (t > 200) air.remove(i);
                continue;
            }
            float k = t / 128;
            b.x0 = b.track.between(k, 0, 0) / 4;
            b.y0 = b.track.between(k, 0, 1) / 4;
            b.z0 = b.track.between(k, 0, 2) / 4;
            b.spin += real * 9;
            b.there = true;
            while (b.seen < b.track.events.length && b.track.events[b.seen][0] <= t) {
                int[] n = b.track.events[b.seen++];
                hit(n[1], n[3], n[4] / 255f);
                if (n[1] == Step.Track.IN) swing.speed += (b.x0 - hoop) * 6;
            }
            if (t > b.track.count) air.remove(i);
        }
        if (!held && (hx != 0 || hy != 0)) {
            float k = (float) Math.exp(-real * 16);
            hx = Math.abs(hx) < .5f ? 0 : hx * k;
            hy = Math.abs(hy) < .5f ? 0 : hy * k;
        }
        toll(ms);
        return true;
    }

    /** Counts down before it begins and before it ends. */
    private void toll(long ms) {
        int left = ms < 0 ? 1000 + (int) Math.ceil(-ms / 1000f) : (int) Math.ceil((time - ms) / 1000f);
        if (left != tolled && !closed) {
            if (left > 1000) sound(Tones.TICK, .5f, 1);
            else if (tolled > 1000 && tolled < 2000) {
                sound(Tones.FOUND, .5f, 1);
                feel(true);
            } else if (left == 10) {
                sound(Tones.TICK, .5f, 1);
                feel(true);
            } else if (left < 6 && left > 0) sound(Tones.TICK, .32f, left == 1 ? 1.12f : 1);
            tolled = left;
        }
        // What is still in the air counts, so it is seen to its end.
        if (ms >= time && !closed) {
            closed = true;
            held = false;
            asked = -1.3f;
            sound(Tones.TIME, .6f, 1);
            feel(true);
            if (air.isEmpty()) asked = 1.2f;
        } else if (closed) {
            asked += real;
            if (asked > 1.5f || asked > 0 && asked - real <= 0) {
                asked = Math.min(asked, .01f);
                out.accept("over");
            }
        }
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (board == null || balls == null || getWidth() == 0) return;
        lay();
        see();
        cut(c);
        p.setShader(null);
        p.setColor(-1);
        back(c);
        float ms = live && alone() ? clock() : 0;
        // Behind the board, behind the rim, and before everything.
        balls(c, 0);
        hoop(c);
        balls(c, 1);
        net(c, true);
        rim(c, true);
        balls(c, 2);
        net(c, false);
        rim(c, false);
        balls(c, 3);
        if (live && alone() && !closed) hand(c, ms);
        if (live && pop.at > .01f) badge(c, "+" + popped, px(hoop, AWAY) + 74 * d, py(AWAY, HIGH) + 6 * d - Math.min(1, popAge) * 14 * d, pop.at, popped == 3 ? dark ? 0xffe3bd5c : 0xffe9bf55 : FourView.mine(false), popped == 3 ? 0xff241d08 : -1);
        if (live && alone() && ms < 700) countdown(c, ms);
        if (live && closed && alone()) hint(c, "Time", box.centerX(), box.bottom - 60 * d);
        if (live && stage.equals("ready") && !Games.over(e)) stillBall(c);
        if (panel.at > .01f) lists(c);
        c.restore();
        if (live) head(c, ms);
    }

    private void back(Canvas c) {
        float k = at(WALL), x = px(0, WALL), top = py(WALL, 6000);
        float w = 4200 * k, h = 7000 * k;
        for (int i = -1; i <= 1; i++) {
            r.set(x + (i - .5f) * w, top, x + (i + .5f) * w + 1, top + h);
            if (r.right > box.left && r.left < box.right) c.drawBitmap(wall, null, r, p);
        }
        // Light from two lamps under the roof.
        p.setShader(new LinearGradient(0, box.top, 0, box.bottom, new int[] {dark ? 0x22fff0c8 : 0x44fffaf0, 0, dark ? 0x99000000 : 0x55000000}, new float[] {0, .5f, 1}, Shader.TileMode.CLAMP));
        c.drawRect(box, p);
        p.setShader(null);
        // The rail.
        for (int i = 0; i < 2; i++) {
            float y = py(WALL - 60, 3560 - i * 330), t = 34 * k;
            p.setColor(0x33000000);
            c.drawRect(box.left, y + t * 1.1f, box.right, y + t * 2.6f, p);
            p.setColor(dark ? 0xff48544f : 0xff8d958f);
            c.drawRect(box.left, y - t, box.right, y + t, p);
            p.setColor(dark ? 0xff6d7a74 : 0xffc3c9c2);
            c.drawRect(box.left, y - t * .75f, box.right, y - t * .2f, p);
            p.setColor(0x40000000);
            c.drawRect(box.left, y + t * .55f, box.right, y + t, p);
        }
    }

    private void hoop(Canvas c) {
        float k = at(AWAY + BEHIND), x = px(hoop, AWAY + BEHIND), kw = at(WALL);
        // Its shadow on the wall.
        Stuff.shadow(c, px(hoop + 190, WALL), py(WALL, 3020), 1180 * kw, 900 * kw, dark ? .50f : .34f);
        // The arms that carry it.
        for (int i = -1; i <= 1; i += 2) {
            for (int j = 0; j < 2; j++) {
                float a = px(hoop + i * 230, WALL - 80), b = py(WALL - 80, 3560 - j * 330), e = px(hoop + i * 230, AWAY + BEHIND + 40), g = py(AWAY + BEHIND + 40, 3480 - j * 330);
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setStrokeWidth(60 * k);
                p.setColor(dark ? 0xff37423d : 0xff6f7772);
                c.drawLine(a, b, e, g, p);
                p.setStrokeWidth(18 * k);
                p.setColor(dark ? 0xff5e6a65 : 0xffaab0aa);
                c.drawLine(a - 12 * k, b - 12 * k, e - 12 * k, g - 12 * k, p);
                p.setStrokeCap(Paint.Cap.BUTT);
            }
        }
        float shake = ring.at * .02f * d;
        // Its lower side, then its front.
        float k2 = at(AWAY + BEHIND + 60), x2 = px(hoop, AWAY + BEHIND + 60), low = py(AWAY + BEHIND + 60, 2930), top = py(AWAY + BEHIND, 3780) + shake, bottom = py(AWAY + BEHIND, 2930) + shake;
        path.rewind();
        path.moveTo(x - 600 * k, bottom - 3 * k);
        path.lineTo(x + 600 * k, bottom - 3 * k);
        path.lineTo(x2 + 600 * k2, low);
        path.lineTo(x2 - 600 * k2, low);
        path.close();
        p.setColor(dark ? 0xff0f2a23 : 0xff0f4a3b);
        c.drawPath(path, p);
        p.setColor(-1);
        r.set(x - 620 * k, top, x + 620 * k, bottom);
        c.drawBitmap(board, null, r, p);
        // The shadows of the balls on it.
        for (Ball b : air) if (b.there && b.y0 < AWAY + BEHIND && b.z0 > 2700 && Math.abs(b.x0 - hoop) < 700) {
            float off = AWAY + BEHIND - b.y0, dim = clamp(1 - off / 1600, 0, 1);
            c.save();
            c.clipRect(r);
            Stuff.shadow(c, px(b.x0 + off * .35f, AWAY + BEHIND), py(AWAY + BEHIND, b.z0 - off * .5f), 190 * k, 190 * k, .5f * dim);
            c.restore();
        }
        // The plate that holds the rim.
        float hy = py(AWAY + BEHIND, HIGH) + shake;
        Stuff.shadow(c, x + 40 * k, hy + 90 * k, 300 * k, 150 * k, .35f);
        p.setColor(0xff8e3022);
        c.drawRoundRect(x - 95 * k, hy - 55 * k, x + 95 * k, hy + 75 * k, 12 * k, 12 * k, p);
        p.setColor(0xffbf4836);
        c.drawRoundRect(x - 95 * k, hy - 55 * k, x + 95 * k, hy + 60 * k, 12 * k, 12 * k, p);
        // The neck to the ring.
        float k3 = at(AWAY + RIM), ny = py(AWAY + RIM, HIGH) + shake + sag(1);
        path.rewind();
        path.moveTo(x - 70 * k, hy + 10 * k);
        path.lineTo(x + 70 * k, hy + 10 * k);
        path.lineTo(px(hoop, AWAY + RIM) + 60 * k3, ny);
        path.lineTo(px(hoop, AWAY + RIM) - 60 * k3, ny);
        path.close();
        p.setColor(0xffa33a2a);
        c.drawPath(path, p);
    }

    /** The rim gives a little when something hits it, most at its front. */
    private float sag(float y) { return -ring.at * .10f * d * (1 - y) / 2; }

    private void rim(Canvas c, boolean behind) {
        for (int pass = 0; pass < 3; pass++) {
            path.rewind();
            for (int i = 0; i <= 24; i++) {
                double a = Math.PI * i / 24 + (behind ? 0 : Math.PI);
                float co = (float) Math.cos(a), si = (float) Math.sin(a), y = AWAY + si * RIM;
                float x = px(hoop + co * RIM, y), z = py(y, HIGH) + sag(si) + (pass == 2 ? -4 * at(AWAY) : pass == 1 ? -1 * at(AWAY) : 0);
                if (i == 0) path.moveTo(x, z);
                else path.lineTo(x, z);
            }
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeWidth((pass == 0 ? 27 : pass == 1 ? 19 : 6) * at(behind ? AWAY + RIM : AWAY - RIM));
            p.setColor(pass == 0 ? 0xff83281b : pass == 1 ? behind ? 0xffb33f2e : 0xffcf4f3b : behind ? 0xffd87a66 : 0xfff0a08d);
            c.drawPath(path, p);
        }
        p.setStyle(Paint.Style.FILL);
        p.setStrokeCap(Paint.Cap.BUTT);
    }

    private void net(Canvas c, boolean behind) {
        int many = 12, rows = 6;
        float long_ = 400 + drop.at * .9f;
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        float k = at(AWAY);
        for (int pass = 0; pass < 2; pass++) {
            p.setStrokeWidth((pass == 0 ? 13 : 8) * k);
            p.setColor(pass == 0 ? behind ? 0x22000000 : 0x3a000000 : behind ? dark ? 0xff9aa29b : 0xffc9c8bd : dark ? 0xffe4e2d6 : 0xfffffdf6);
            for (int j = 0; j < rows; j++)
                for (int i = 0; i < many; i++)
                    for (int o = 0; o < 2; o++) {
                        float a = i + j % 2 * .5f, b = a + (o == 0 ? .5f : -.5f);
                        double mid = (a + b) / 2 * 2 * Math.PI / many;
                        if (Math.sin(mid) > 0 != behind) continue;
                        knot(a, j, rows, long_, q);
                        knot(b, j + 1, rows, long_, q2);
                        float o1 = pass == 0 ? 3 * k : 0;
                        c.drawLine(q[0] + o1, q[1] + o1, q2[0] + o1, q2[1] + o1, p);
                    }
        }
        p.setStyle(Paint.Style.FILL);
        p.setStrokeCap(Paint.Cap.BUTT);
    }

    private final float[] q = new float[2], q2 = new float[2];

    private void knot(float i, int j, int rows, float long_, float[] to) {
        double a = i * 2 * Math.PI / 12;
        float t = j / (float) rows, wide = mix(RIM - 6, 128, (float) Math.pow(t, .75)), z = HIGH - 10 - t * long_, x = hoop + swing.at * t * t * .45f;
        // It makes room for the ball.
        for (Ball b : air) if (b.there) wide = room(wide, b.x0, b.y0, b.z0, z);
        if (!live && phase == FLYING && track != null) for (int n = 0; n < track.balls; n++)
            if (track.at((int) (super.time * 128), n, 0) != Step.Track.NOWHERE) wide = room(wide, track.between(super.time, n, 0) / 4, track.between(super.time, n, 1) / 4, track.between(super.time, n, 2) / 4, z);
        float y = AWAY + (float) Math.sin(a) * wide;
        to[0] = px(x + (float) Math.cos(a) * wide, y);
        to[1] = py(y, z) + sag((float) Math.sin(a)) * (1 - t);
    }

    private float room(float wide, float x, float y, float z, float at) {
        float h = z - at;
        if (Math.abs(h) > BALL || Math.hypot(x - hoop, y - AWAY) > 170 || z > HIGH) return wide;
        return Math.max(wide, (float) Math.sqrt(BALL * BALL - h * h) + 14);
    }

    // -- the balls

    private int layer(float x, float y, float z) {
        if (y > AWAY + BEHIND) return 0;
        if (y < AWAY - RIM - 60) return 3;
        if (z > HIGH) return 1;
        return Math.hypot(x - hoop, y - AWAY) < RIM + 60 ? 2 : y > AWAY ? 1 : 3;
    }

    private void balls(Canvas c, int layer) {
        if (!live) {
            if (phase != FLYING || track == null) return;
            for (int i = 0; i < track.balls; i++) {
                if (track.at((int) (super.time * 128), i, 0) == Step.Track.NOWHERE) continue;
                float x = track.between(super.time, i, 0) / 4, y = track.between(super.time, i, 1) / 4, z = track.between(super.time, i, 2) / 4;
                if (layer(x, y, z) == layer) ball(c, px(x, y), py(y, z), BALL * at(y), super.time * 9 + i, 1);
            }
            return;
        }
        for (Ball b : air) {
            if (!b.there) {
                if (layer == 3) ball(c, px(b.x, 0) + b.dx, py(0, HAND) + b.dy, BALL * at(0), b.spin, 1);
                continue;
            }
            if (layer(b.x0, b.y0, b.z0) != layer) continue;
            float t = (clock() * .128f - b.at) / 128, k = (float) Math.exp(-Math.max(0, t) * 10) * BACK / (b.y0 + BACK);
            ball(c, px(b.x0, b.y0) + b.dx * k, py(b.y0, b.z0) + b.dy * k, BALL * at(b.y0), b.spin, 1);
        }
    }

    private void ball(Canvas c, float x, float y, float n, float spin, float seen) {
        int i = Math.floorMod((int) (spin / Math.PI * TURNS), TURNS);
        p.setColor(-1);
        p.setAlpha((int) (255 * seen));
        r.set(x - n, y - n, x + n, y + n);
        c.drawBitmap(balls[i], null, r, p);
        p.setAlpha(255);
    }

    private float place() { return places.length > thrown ? places[thrown] : 0; }

    /** The ball that waits for the finger. It comes up from below. */
    private void hand(Canvas c, float ms) {
        if (thrown >= places.length || ms < -LEAD) return;
        float since = (ms * .128f - last) / 128, in = thrown == 0 ? 1 : out((since - .38f) / .42f);
        if (in <= 0) return;
        float x = px(place(), 0) + hx, y = py(0, HAND) + hy + (1 - in) * 190 * d + (held ? 0 : (float) Math.sin(idle * 2.4f) * 2.5f * d), n = BALL * at(0);
        Stuff.shadow(c, x + n * .2f, y + n * 1.15f, n * 1.25f, n * .5f, .42f);
        ball(c, x, y, n, 1.1f + (1 - in) * 5, 1);
        if (!held && ms > -2400 && (weak || thrown == 0)) hint(c, weak && !tapped ? "Flick it faster" : "Flick the ball at the hoop", box.centerX(), y + n + 26 * d);
    }

    private void stillBall(Canvas c) {
        float x = px(0, 0), y = py(0, HAND), n = BALL * at(0);
        Stuff.shadow(c, x + n * .2f, y + n * 1.15f, n * 1.25f, n * .5f, .42f);
        ball(c, x, y, n, 1.1f, 1);
    }

    private void countdown(Canvas c, float ms) {
        String t = ms >= 0 ? "Go" : "" + (int) Math.ceil(-ms / 1000);
        float part = ms >= 0 ? ms / 700 : 1 - (-ms / 1000 - (float) Math.floor(-ms / 1000)), a = part < .15f ? part / .15f : 1 - smooth((part - .5f) / .5f);
        float size = (ms >= 0 ? 80 : 104) * sp * (1.25f - .25f * out(part * 3)), x = box.centerX(), y = box.top + box.height() * .56f;
        Stuff.shadow(c, x, y, size * 1.3f, size * 1.1f, .38f * a);
        font(size, 700, Stuff.clear(-1, a), Paint.Align.CENTER);
        text(c, t, x, y);
    }

    // -- the clock and the points

    private void head(Canvas c, float ms) {
        boolean wide = lying();
        float a = wide ? box.right + 12 * d : box.left + 8 * d, b = wide ? getWidth() - 10 * d : box.right - 8 * d, top = box.top + 8 * d, high = 54 * sp, y = top + high / 2;
        plate(c, a, top, b, top + high, 16 * d);
        if (panel.to > .5f || Games.over(e)) {
            boolean both = Games.over(e);
            font(14 * sp, 550, color(R.color.ink), Paint.Align.LEFT);
            text(c, "You", a + 14 * d, y);
            font(27 * sp, 680, color(R.color.ink), Paint.Align.LEFT);
            text(c, "" + Math.round(sum(mine) * smooth(count)), a + 54 * sp, y);
            font(14 * sp, 550, color(both ? R.color.ink : R.color.dim), Paint.Align.RIGHT);
            text(c, who, b - 14 * d, y, (b - a) * .3f);
            float w = Math.min((b - a) * .3f, p.measureText(who));
            if (both) {
                font(27 * sp, 680, color(R.color.ink), Paint.Align.RIGHT);
                text(c, "" + Math.round(sum(theirs) * smooth(count)), b - 26 * d - w, y);
            }
            return;
        }
        float left = clamp((time - Math.max(0, ms)) / 1000, 0, time / 1000f);
        if (!alone()) left = time / 1000f;
        boolean soon = left <= 10 && alone();
        font(14 * sp, 550, color(R.color.mid), Paint.Align.LEFT);
        text(c, "Points", a + 14 * d, y);
        font(27 * sp, 680, color(R.color.ink), Paint.Align.LEFT);
        text(c, "" + sum(mine), a + 68 * sp, y);
        font(27 * sp, 680, color(soon ? R.color.red : R.color.ink), Paint.Align.RIGHT);
        text(c, "0:" + (int) Math.ceil(left) / 10 + (int) Math.ceil(left) % 10, b - 14 * d, y);
        // What is left of the time.
        float w = b - a - 28 * d, h = 3 * d;
        p.setColor(Stuff.clear(color(R.color.ink), .12f));
        c.drawRoundRect(a + 14 * d, top + high - 8 * d, a + 14 * d + w, top + high - 8 * d + h, h, h, p);
        p.setColor(color(soon ? R.color.red : R.color.accent));
        c.drawRoundRect(a + 14 * d, top + high - 8 * d, a + 14 * d + w * left * 1000 / time, top + high - 8 * d + h, h, h, p);
    }

    /** Every throw, one after the other. */
    private void lists(Canvas c) {
        boolean both = Games.over(e);
        int row = 13, rows = Math.max(1, (Math.max(mine.size(), both ? theirs.size() : 0) + row - 1) / row);
        float w = Math.min(box.width() - 24 * d, 420 * d), cell = (w - 28 * d) / row, line = Math.min(cell, 26 * d);
        float one = 26 * sp + rows * line + 10 * d, high = one * (both ? 2 : 1) + 8 * d, x = box.centerX() - w / 2, y = box.bottom - 12 * d - high + (1 - panel.at) * (high + 30 * d);
        plate(c, x, y, x + w, y + high, 18 * d);
        for (int i = 0; i < (both ? 2 : 1); i++) {
            ArrayList<Integer> all = i == 0 ? mine : theirs;
            float t = y + 6 * d + i * one;
            int in = 0;
            for (int n : all) if (n > 0) in++;
            font(13 * sp, 600, color(R.color.ink), Paint.Align.LEFT);
            text(c, i == 0 ? "You" : who, x + 16 * d, t + 13 * sp, w * .5f);
            font(13 * sp, 500, color(R.color.mid), Paint.Align.RIGHT);
            text(c, in + " of " + all.size() + " went in", x + w - 16 * d, t + 13 * sp);
            for (int k = 0; k < all.size(); k++) {
                if (k > count * all.size()) break;
                float cx = x + 14 * d + (k % row + .5f) * cell, cy = t + 26 * sp + (k / row + .5f) * line, n = Math.min(cell, line) * .38f;
                int v = all.get(k);
                p.setColor(v == 3 ? dark ? 0xffe3bd5c : 0xffe9bf55 : v == 2 ? dark ? 0xff39ab8a : 0xff2a9a7b : Stuff.clear(color(R.color.ink), .13f));
                c.drawCircle(cx, cy, v == 0 ? n * .42f : n, p);
                if (v == 0) continue;
                font(n * 1.25f, 650, v == 3 ? 0xff241d08 : -1, Paint.Align.CENTER);
                text(c, "" + v, cx, cy);
            }
        }
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!ready()) {
            held = false;
            return super.onTouchEvent(m);
        }
        float x = m.getX(), y = m.getY();
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (y < box.top + box.height() * .25f) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                follow(m);
                held = true;
                sx = fx = x;
                sy = fy = y;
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

    /** Where the line of the finger crosses the height of the hoop, and further the faster it was. */
    private void loose(float[] v) {
        int now = (int) (clock() * 128 / 1000);
        if (slow(v, 260) || now < 0 || thrown >= places.length) return;
        // One that is a moment too early goes as soon as it can.
        if (now < last + GAP - 10) return;
        now = Math.max(now, last + GAP);
        if (now >= time * 128 / 1000) return;
        float from = px(place(), 0) + hx, high = py(0, HAND) + hy - py(AWAY, HIGH), x = (from + v[0] / -v[1] * Math.max(120 * d, high) - mx) / at(AWAY);
        if (clock() < path_[0][0] - 1200) x = mix(x, hoop, .25f);
        float to = x - place(), far = 420 * (float) Math.log(-v[1] / (1700 * d));
        far = (float) Math.hypot(AWAY + clamp(far, -1200, 900), to);
        double flat = far * Math.sqrt(4905 / (far * 1.7320508 - 1350));
        int power = (int) clamp(Math.round((flat * 2 - 5600) / 3.5), 0, 1023), side = (int) clamp(Math.round(256 + Math.atan2(to, AWAY) * 800), 0, 511);
        Ball b = new Ball();
        b.at = now;
        b.x = place();
        b.dx = hx;
        b.dy = hy;
        b.spin = 1.1f;
        air.add(b);
        out.accept(String.format("shot|%02x|%08x", thrown, now << 19 | side << 10 | power));
        thrown++;
        last = now;
        hx = hy = 0;
        sound(Tones.WHOOSH, .3f, 1.1f);
        feel(false);
    }

    @Override void tools(Consumer<View> row) {
        if (!live || !stage.equals("ready") || Games.over(e)) return;
        row.accept(Look.pill(on, Look.FULL, "Start", () -> {
            if (!stage.equals("ready") || starting) return;
            starting = true;
            postDelayed(() -> starting = false, 1500);
            out.accept("round");
        }));
    }

    @Override String say() {
        return switch (stage) {
            case "ready" -> "The hall is empty until you start.";
            case "play" -> "Your round is on. " + sum(mine) + " points so far.";
            default -> "You have " + sum(mine) + " points" + (Games.over(e) ? ", they have " + sum(theirs) + "." : ".");
        };
    }
}
