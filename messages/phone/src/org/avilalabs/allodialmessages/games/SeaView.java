package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Random;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Sea battle. The sea that is shot at is the large one, ours lies small under theirs, and they change places. */
final class SeaView extends GameView {
    private static final int[] LONG = {5, 4, 3, 3, 2};
    private static final int NONE = -1;

    /** One of the two parts of the sea: 0 is ours and 1 theirs. */
    private static final class Part {
        final int[] shots = new int[100];
        int[] ships = {};
        final ArrayList<int[]> sunk = new ArrayList<>();
    }

    /** A drop, a piece of smoke or a ring. */
    private static final class Bit {
        int kind, color;
        float x, y, vx, vy, age, life, size;
    }

    private final Part[] parts = {new Part(), new Part()};
    private final Water water;
    private final Random r = new Random();
    private final ArrayList<Bit> bits = new ArrayList<>();
    private final Spring swap = new Spring(170, 24), middle = new Spring(170, 24);
    private Bitmap[][] pictures;
    private float w, now = 9, time, glow;
    private String phase = "";
    private int salvo;
    /** What we choose, and what is on its way. */
    private final ArrayList<Integer> chosen = new ArrayList<>();
    private int[] flying = {}, results = {};
    private int at, landed;
    private boolean falling, sent;
    /** While hiding: where our ships are, which one the finger has, and where it holds it. */
    private int[] place;
    private int held = NONE;
    private float fx, fy, ox, oy, gone;

    SeaView(MainActivity on) {
        super(on);
        water = new Water(dark, d);
        swap.set(1);
    }

    /** A shot is worth watching, so only a tap ends it. */
    @Override boolean quick() { return false; }

    @Override float high() { return 1.56f; }

    @Override float cardHigh() { return 1; }

    @Override RectF core() { return new RectF(0, 0, getWidth(), getWidth()); }

    @Override void fit(float w, float h) {
        this.w = w;
        pictures = new Bitmap[4][];
        int cell = Math.round(w / 10);
        for (int k = 0; k < 4; k++) {
            int kind = k;
            pictures[k] = new Bitmap[5];
            for (int i = 0; i < 5; i++) {
                int ship = i;
                pictures[k][i] = Stuff.kept("ship" + i + "," + k + "," + cell + dark, () -> ship(ship, cell, kind % 2 == 1, kind > 1));
            }
        }
    }

    // -- ships

    private static Path hull(float l, float wide, float in) {
        Path q = new Path();
        float a = 9 + in, b = l - 5 - in * 1.7f, h = wide - in, bend = l - 62 - l * .10f;
        q.moveTo(a + 9, 50 - h * .86f);
        q.quadTo(l * .4f, 50 - h * 1.06f, bend, 50 - h * .93f);
        q.quadTo(b - 22, 50 - h * .55f, b, 50);
        q.quadTo(b - 22, 50 + h * .55f, bend, 50 + h * .93f);
        q.quadTo(l * .4f, 50 + h * 1.06f, a + 9, 50 + h * .86f);
        q.quadTo(a - 2, 50, a + 9, 50 - h * .86f);
        q.close();
        return q;
    }

    private static Path box(float x, float y, float a, float b, float round) {
        Path q = new Path();
        q.addRoundRect(x - a, y - b, x + a, y + b, round, round, Path.Direction.CW);
        return q;
    }

    private static Path disc(float x, float y, float r) {
        Path q = new Path();
        q.addCircle(x, y, r, Path.Direction.CW);
        return q;
    }

    private Bitmap ship(int i, int cell, boolean down, boolean theirs) {
        int l = LONG[i] * 100;
        int hull = theirs ? dark ? 0xff6a6f72 : 0xff4b5257 : dark ? 0xff9ba5a3 : 0xffa9b3b1;
        int deck = theirs ? dark ? 0xff555a5d : 0xff646b70 : dark ? 0xffb7b1a3 : 0xffd9d2c2;
        int house = theirs ? dark ? 0xff7d8386 : 0xff7b8389 : dark ? 0xffc9cfcd : 0xffeef1f0;
        int mark = theirs ? dark ? 0xffe9e4d9 : 0xff23282b : FourView.mine(false);
        Bitmap b = Bitmap.createBitmap(down ? cell : cell * LONG[i], down ? cell * LONG[i] : cell, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        float wide = 25 + LONG[i] * 1.6f;
        if (i == 3) {
            // A boat that can dive: round all over, with a tower.
            layer(c, b, cell, down, hull(l, 25, 0), hull, .5f, 22, 0);
            layer(c, b, cell, down, box(l * .47f, 50, 34, 10, 10), house, .5f, 8, 5);
            layer(c, b, cell, down, disc(l * .52f, 50, 5), mark, .6f, 5, 3);
            layer(c, b, cell, down, box(l * .20f, 50, 5, 21, 4), hull, .4f, 5, 2);
            return b;
        }
        layer(c, b, cell, down, hull(l, wide, 0), hull, .35f, 9, 0);
        layer(c, b, cell, down, hull(l, wide, 6), deck, .12f, 3, 0);
        switch (i) {
            case 0 -> {
                // A long flat one, with a line for landing and a small house at the side.
                layer(c, b, cell, down, box(l * .44f, 50, l * .36f, 1.6f, 1), house, .1f, 1, 0);
                layer(c, b, cell, down, box(l * .56f, 67, 44, 7, 4), house, .4f, 6, 5);
                layer(c, b, cell, down, box(l * .58f, 67, 13, 5, 3), mark, .4f, 5, 4);
                layer(c, b, cell, down, box(l * .20f, 38, 17, 5, 5), hull, .4f, 5, 3);
                layer(c, b, cell, down, box(l * .32f, 38, 17, 5, 5), hull, .4f, 5, 3);
            }
            case 1 -> {
                gun(c, b, cell, down, l * .74f, 1, hull);
                gun(c, b, cell, down, l * .20f, -1, hull);
                layer(c, b, cell, down, box(l * .47f, 50, 56, 14, 7), house, .4f, 8, 6);
                layer(c, b, cell, down, box(l * .53f, 50, 21, 10, 5), house, .4f, 6, 5);
                layer(c, b, cell, down, disc(l * .40f, 50, 9), mark, .4f, 7, 5);
            }
            case 2 -> {
                gun(c, b, cell, down, l * .72f, 1, hull);
                layer(c, b, cell, down, box(l * .42f, 50, 42, 13, 7), house, .4f, 8, 6);
                layer(c, b, cell, down, disc(l * .34f, 50, 8.5f), mark, .4f, 7, 5);
                layer(c, b, cell, down, disc(l * .50f, 50, 6), hull, .4f, 5, 4);
            }
            default -> {
                layer(c, b, cell, down, box(l * .40f, 50, 26, 12, 7), house, .4f, 8, 6);
                layer(c, b, cell, down, disc(l * .34f, 50, 6.5f), mark, .4f, 5, 4);
            }
        }
        return b;
    }

    private void gun(Canvas c, Bitmap b, int cell, boolean down, float x, int way, int color) {
        layer(c, b, cell, down, box(x + way * 21, 45, 13, 2, 2), color, .5f, 2, 3);
        layer(c, b, cell, down, box(x + way * 21, 55, 13, 2, 2), color, .5f, 2, 3);
        layer(c, b, cell, down, disc(x, 50, 12.5f), color, .5f, 8, 5);
    }

    /** One part of a ship, with the shadow it throws on what is under it. */
    private void layer(Canvas c, Bitmap b, int cell, boolean down, Path q, int color, float gloss, float soft, float over) {
        int bw = b.getWidth(), bh = b.getHeight();
        float s = cell / 100f;
        if (down) {
            Matrix m = new Matrix();
            m.setValues(new float[] {0, 1, 0, 1, 0, 0, 0, 0, 1});
            q.transform(m);
        }
        if (over > 0) {
            Paint k = new Paint(Paint.ANTI_ALIAS_FLAG);
            k.setColor(0x8c000000);
            k.setMaskFilter(new BlurMaskFilter(Math.max(1, over * s * .7f), BlurMaskFilter.Blur.NORMAL));
            c.save();
            c.scale(s, s);
            c.translate(over * .6f, over * .8f);
            c.drawPath(q, k);
            c.restore();
        }
        int[] px = new int[bw * bh];
        b.getPixels(px, 0, bw, 0, 0, bw, bh);
        Stuff.carved(px, bw, bh, q, s, color, gloss, soft);
        b.setPixels(px, 0, bw, 0, 0, bw, bh);
    }

    // -- the game

    private void read(JSONObject v) {
        phase = v.optString("phase");
        salvo = Integer.parseInt(v.optString("salvo", "0"));
        flying = Games.numbers(v.optString("flying"));
        at = v.optString("flying_at").equals("me") ? 0 : 1;
        results = new int[0];
        String[] names = {"mine", "theirs"};
        for (int k = 0; k < 2; k++) {
            Arrays.fill(parts[k].shots, NONE);
            int[] s = Games.numbers(v.optString(names[k])), down = Games.numbers(v.optString(names[k] + "_sunk"));
            for (int i = 0; i + 1 < s.length; i += 2) parts[k].shots[s[i]] = s[i + 1];
            parts[k].sunk.clear();
            for (int i = 0; i + 1 < down.length; i += 2) parts[k].sunk.add(new int[] {down[i], down[i + 1]});
            parts[k].ships = Games.numbers(v.optString(k == 0 ? "ships" : "theirs_ships"));
        }
    }

    @Override void rest() {
        read(v);
        falling = sent = false;
        landed = 0;
        glow = 0;
        chosen.removeIf(s -> parts[1].shots[s] != NONE);
        if (flying.length > 0 || !turn()) chosen.clear();
        boolean hiding = phase.equals("place");
        if (hiding && place == null && live) shuffle();
        if (!hiding) place = null;
        // The large one is where something happens next.
        boolean theirs = switch (phase) {
            case "fire" -> flying.length > 0 ? at == 1 : e.optBoolean("turn");
            case "over" -> !e.optString("end").equals("lost");
            default -> false;
        };
        to(theirs ? 1 : 0);
        middle.to = live && (hiding || phase.equals("wait")) ? 1 : 0;
        if (!live) middle.set(0);
        changed.run();
    }

    private void to(int k) {
        if (live && Look.moves() && getWidth() > 0) swap.to = k;
        else swap.set(k);
    }

    @Override boolean shown(Step s) { return s.move.length > 17 || s.move.length == 0; }

    @Override void go(Step s) {
        read(s.before);
        sent = false;
        chosen.clear();
        time = 0;
        landed = 0;
        if (flying.length == 0) {
            // Shots leave.
            flying = s.move;
            at = s.mine ? 1 : 0;
            to(at);
            falling = false;
            results = new int[0];
            sound(Tones.WHOOSH, .5f, 1);
            glow = .01f;
            return;
        }
        // And here is what they hit.
        results = s.move;
        to(at);
        falling = true;
        glow = 0;
    }

    private static final float FALL = .42f, APART = .34f;

    @Override boolean tick(float dt) {
        now += dt;
        boolean more = swap.tick(dt) | middle.tick(dt);
        for (int i = bits.size() - 1; i >= 0; i--) {
            Bit b = bits.get(i);
            b.age += dt;
            if (b.age > b.life) {
                bits.remove(i);
                continue;
            }
            if (b.age < 0) continue;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            if (b.kind == 0) b.vy += w * 1.5f * dt;
            else {
                b.vx *= 1 - 1.8f * dt;
                b.vy *= 1 - 1.8f * dt;
            }
        }
        if (glow > 0 && glow < 1) {
            glow = Math.min(1, glow + dt / .55f);
            if (glow >= 1) ended();
            more = true;
        }
        if (falling) {
            time += dt;
            if (landed < flying.length && time > landed * APART + FALL) land();
            if (landed >= flying.length && time > (flying.length - 1) * APART + FALL + (parts[at].sunk.isEmpty() ? .7f : .9f)) {
                falling = false;
                ended();
            }
            more = true;
        }
        return more || !bits.isEmpty() || live && Look.moves();
    }

    private void land() {
        int cell = flying[landed], k = 0, r0 = 0;
        for (int i = 0; i <= landed && k < results.length; i++) {
            r0 = results[k++];
            if (r0 == 2) k += 2;
        }
        landed++;
        parts[at].shots[cell] = r0;
        float s = w / 10, x = (cell % 10 + .5f) * s, y = (cell / 10 + .5f) * s;
        if (r0 == 0) {
            sound(Tones.SPLASH, .55f, .9f + r.nextFloat() * .2f);
            for (int i = 0; i < 3; i++) bit(2, x, y, 0, 0, .75f + .25f * i, s * (.55f + .4f * i), 0xffffffff, -.09f * i);
            for (int i = 0; i < 16; i++) {
                float a = r.nextFloat() * 6.28f, f = s * (.3f + r.nextFloat() * 1.1f);
                bit(0, x, y, (float) Math.cos(a) * f, (float) Math.sin(a) * f * .5f - s * (2.2f + r.nextFloat() * 2.4f), .55f, s * .055f, 0xffffffff, 0);
            }
            return;
        }
        feel(true);
        sound(r0 == 2 ? Tones.SINK : Tones.HIT, r0 == 2 ? .9f : .7f, 1);
        bit(3, x, y, 0, 0, .30f, s * 1.5f, 0xffffe2b0, 0);
        for (int i = 0; i < 12; i++) {
            float a = r.nextFloat() * 6.28f, f = s * (.4f + r.nextFloat() * 2.2f);
            bit(0, x, y, (float) Math.cos(a) * f, (float) Math.sin(a) * f - s * 1.6f, .6f, s * .05f, i % 2 == 0 ? 0xffffc76b : 0xffe2483d, 0);
        }
        for (int i = 0; i < 9; i++) {
            float a = r.nextFloat() * 6.28f, f = s * r.nextFloat() * .9f;
            bit(1, x, y, (float) Math.cos(a) * f + s * .2f, (float) Math.sin(a) * f - s * .5f, 1.1f + r.nextFloat() * .5f, s * (.5f + r.nextFloat() * .4f),
                0xff2a2d2f, -.03f * i);
        }
        if (r0 != 2) return;
        int ship = results[k - 2], where = results[k - 1];
        parts[at].sunk.add(new int[] {ship, where});
        for (int i = 0; i < LONG[ship]; i++) {
            int q = where % 100 + i * (where >= 100 ? 10 : 1);
            parts[at].shots[q] = 2;
            float a = (q % 10 + .5f) * s, b = (q / 10 + .5f) * s;
            bit(3, a, b, 0, 0, .35f, s * 1.3f, 0xffffe2b0, -.07f * i);
            bit(2, a, b, 0, 0, 1.1f, s * 1.1f, 0xffffffff, -.07f * i);
            for (int n = 0; n < 4; n++) bit(1, a, b, s * (r.nextFloat() - .4f), -s * (.3f + r.nextFloat()), 1.5f, s * .8f, 0xff2a2d2f, -.07f * i - .05f * n);
        }
    }

    private void bit(int kind, float x, float y, float vx, float vy, float life, float size, int color, float age) {
        Bit b = new Bit();
        b.kind = kind;
        b.x = x;
        b.y = y;
        b.vx = vx;
        b.vy = vy;
        b.life = life;
        b.size = size;
        b.color = color;
        b.age = age;
        bits.add(b);
    }

    // -- drawing

    /** Where a part is: large above or small below, or on the way. */
    private RectF where(int k) {
        float t = k == 1 ? swap.at : 1 - swap.at, down = middle.at * (getHeight() - w) * .42f, s = w * .50f, top = w * 1.06f;
        if (!live) return new RectF(0, 0, w, w);
        return new RectF(0, mix(top, down, t), mix(s, w, t), mix(top + s, down + w, t));
    }

    @Override void paint(Canvas c) {
        if (pictures == null) return;
        int large = swap.at > .5f ? 1 : 0;
        if (live) {
            boolean both = !phase.equals("place") && !phase.equals("wait") && !phase.isEmpty();
            if (both) {
                part(c, 1 - large, false);
                list(c, large);
            }
        }
        part(c, large, true);
    }

    private void part(Canvas c, int k, boolean large) {
        RectF o = where(k);
        float z = o.width() / w, s = w / 10;
        Part q = parts[k];
        water.draw(c, o, live ? 18 * d * (.6f + .4f * z) : 0, live && Look.moves() ? now : 0);
        c.save();
        c.translate(o.left, o.top);
        c.scale(z, z);
        p.setColor(Stuff.clear(-1, dark ? .10f : .24f));
        for (int i = 1; i < 10; i++) {
            c.drawRect(i * s - d * .5f / z, 0, i * s + d * .5f / z, w, p);
            c.drawRect(0, i * s - d * .5f / z, w, i * s + d * .5f / z, p);
        }
        if (place != null && k == 0) {
            for (int i = 0; i < 5; i++) if (i != held) vessel(c, i, place[i], false, 1);
            if (held != NONE) {
                boolean fits = fits(held, place[held]);
                int[] at = squares(held, place[held]);
                p.setColor(Stuff.clear(fits ? -1 : 0xffff8a7d, .35f));
                for (int g : at) c.drawRoundRect(g % 10 * s + d, g / 10 * s + d, (g % 10 + 1) * s - d, (g / 10 + 1) * s - d, 4 * d, 4 * d, p);
                boolean down = place[held] >= 100;
                float x = clamp(fx - ox, -s * .3f, w - s * (down ? .7f : LONG[held] - .3f)), y = clamp(fy - oy, -s * .3f, w - s * (down ? LONG[held] - .3f : .7f));
                drawn(c, held, x, y, down, false, 1.06f, 1, s * .3f);
            }
        } else {
            for (int i = 0; i < q.ships.length; i++) {
                int ship = i;
                if (k == 0 || q.sunk.stream().noneMatch(x -> x[0] == ship)) vessel(c, i, q.ships[i], k == 1, k == 1 ? .55f : 1);
            }
            if (k == 1) for (int[] x : q.sunk) vessel(c, x[0], x[1], true, 1);
        }
        for (int i = 0; i < 100; i++) {
            float x = (i % 10 + .5f) * s, y = (i / 10 + .5f) * s;
            if (q.shots[i] == 0) {
                p.setColor(Stuff.clear(-1, dark ? .55f : .85f));
                c.drawCircle(x, y, s * .085f, p);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(d / z);
                p.setColor(Stuff.clear(-1, dark ? .16f : .30f));
                c.drawCircle(x, y, s * .2f, p);
                p.setStyle(Paint.Style.FILL);
            } else if (q.shots[i] > 0) {
                fire(c, x, y, s, i, q.shots[i] == 2);
            }
        }
        if (k == at || flying.length == 0) aims(c, k, s, z);
        if (large) bits(c);
        c.restore();
    }

    private void vessel(Canvas c, int i, int where, boolean theirs, float seen) {
        float s = w / 10, still = live && Look.moves() ? 1 : 0, sway = (float) Math.sin(now * 1.1f + i * 1.7f) * still;
        drawn(c, i, where % 10 * s + sway * s * .012f, where % 100 / 10 * s + (float) Math.cos(now * .9f + i) * s * .014f * still, where >= 100, theirs, 1, seen, s * .05f);
    }

    private void drawn(Canvas c, int i, float x, float y, boolean down, boolean theirs, float size, float seen, float over) {
        float s = w / 10, l = LONG[i] * s, a = down ? s : l, b = down ? l : s;
        Stuff.shadow(c, x + a / 2 + over, y + b / 2 + over * 1.3f, a * (down ? .56f : .53f), b * (down ? .53f : .56f), .55f * seen);
        c.save();
        c.scale(size, size, x + a / 2, y + b / 2);
        p.setColor(-1);
        p.setAlpha((int) (255 * seen));
        c.drawBitmap(pictures[(down ? 1 : 0) + (theirs ? 2 : 0)][i], null, new RectF(x, y, x + a, y + b), p);
        p.setAlpha(255);
        c.restore();
    }

    /** Where something was hit it glows, and a little smoke goes up. */
    private void fire(Canvas c, float x, float y, float s, int i, boolean sunk) {
        float t = live && Look.moves() ? now : 2, beat = .85f + .15f * (float) Math.sin(t * 5 + i * 2.3f);
        Stuff.shadow(c, x, y, s * .46f, s * .46f, .75f);
        p.setColor(sunk ? dark ? 0xff9c3b34 : 0xffa83a32 : dark ? 0xffe25a50 : 0xffd6453b);
        c.drawCircle(x, y, s * (sunk ? .15f : .19f), p);
        p.setColor(Stuff.clear(0xffffd9a0, sunk ? .35f : .9f * beat));
        c.drawCircle(x, y, s * (sunk ? .06f : .085f) * beat, p);
        if (sunk || !live || !Look.moves()) return;
        for (int n = 0; n < 2; n++) {
            float g = (t * .42f + i * .37f + n * .5f) % 1;
            Stuff.shadow(c, x + s * .35f * g, y - s * .75f * g, s * (.14f + .26f * g), s * (.14f + .26f * g), .42f * (1 - g) * Math.min(1, g * 5));
        }
    }

    private void aims(Canvas c, int k, float s, float z) {
        if (flying.length > 0 && k == at) {
            for (int i = landed; i < flying.length; i++) {
                float x = (flying[i] % 10 + .5f) * s, y = (flying[i] / 10 + .5f) * s, in = glow > 0 ? out(glow * 1.4f - i * .2f) : 1;
                cross(c, x, y, s, in, falling ? 1 : .82f + .18f * (float) Math.sin(now * 4 - i));
                if (!falling) continue;
                float t = (time - i * APART) / FALL;
                if (t <= 0 || t >= 1) continue;
                float h = (1 - t * t) * s * 3.4f;
                Stuff.shadow(c, x + h * .25f, y + h * .3f, s * .26f, s * .26f, .35f + .4f * t);
                p.setColor(0xff23282b);
                c.drawCircle(x, y - h, s * (.11f + .10f * (1 - t)), p);
                p.setColor(0x59ffffff);
                c.drawCircle(x - s * .04f, y - h - s * .05f, s * .04f, p);
            }
        }
        if (k == 1) for (int g : chosen) cross(c, (g % 10 + .5f) * s, (g / 10 + .5f) * s, s, 1, 1);
    }

    private void cross(Canvas c, float x, float y, float s, float in, float seen) {
        if (in <= 0) return;
        float a = s * mix(.75f, .36f, in);
        p.setStyle(Paint.Style.STROKE);
        for (int n = 0; n < 2; n++) {
            p.setStrokeWidth(n == 0 ? 4.2f * d : 2 * d);
            p.setColor(Stuff.clear(n == 0 ? 0 : -1, (n == 0 ? .22f : 1) * in * seen));
            c.drawCircle(x, y, a, p);
            for (int i = 0; i < 4; i++) {
                float u = i == 0 ? 1 : i == 1 ? -1 : 0, v = i == 2 ? 1 : i == 3 ? -1 : 0;
                c.drawLine(x + u * a * .62f, y + v * a * .62f, x + u * a * 1.3f, y + v * a * 1.3f, p);
            }
        }
        p.setStyle(Paint.Style.FILL);
    }

    private void bits(Canvas c) {
        for (Bit b : bits) {
            if (b.age < 0) continue;
            float t = b.age / b.life, left = 1 - t;
            switch (b.kind) {
                case 0 -> {
                    p.setColor(Stuff.clear(b.color, left * 1.4f));
                    c.drawCircle(b.x, b.y, b.size * (.5f + .5f * left), p);
                }
                case 1 -> Stuff.shadow(c, b.x, b.y, b.size * (.4f + .8f * out(t)), b.size * (.4f + .8f * out(t)), .36f * left * Math.min(1, t * 8));
                case 2 -> {
                    p.setStyle(Paint.Style.STROKE);
                    p.setStrokeWidth(d * (1 + 2 * left));
                    p.setColor(Stuff.clear(b.color, .8f * left * left));
                    c.drawCircle(b.x, b.y, b.size * out(t), p);
                    p.setStyle(Paint.Style.FILL);
                }
                default -> {
                    p.setShader(new android.graphics.RadialGradient(b.x, b.y, b.size, new int[] {Stuff.clear(-1, left), Stuff.clear(b.color, .85f * left),
                        Stuff.clear(b.color, 0)}, new float[] {0, .3f, 1}, android.graphics.Shader.TileMode.CLAMP));
                    p.setAlpha(255);
                    c.drawCircle(b.x, b.y, b.size, p);
                    p.setShader(null);
                }
            }
        }
    }

    /** Beside the small one: what is still afloat in the large one. */
    private void list(Canvas c, int k) {
        float seen = smooth(Math.abs(swap.at - .5f) * 4 - 1), x = w * .56f, y = w * 1.06f, s = w * .072f;
        if (seen <= 0) return;
        p.setColor(Stuff.clear(color(R.color.mid), seen));
        p.setTextSize(13.5f * d);
        c.drawText(k == 1 ? "Their ships" : "Still afloat here", x, y + 12 * d, p);
        for (int i = 0; i < 5; i++) {
            int ship = i;
            boolean down = parts[k].sunk.stream().anyMatch(q -> q[0] == ship);
            float a = x, b = y + 21 * d + i * s * 1.03f;
            p.setColor(-1);
            p.setAlpha((int) (255 * seen * (down ? .22f : 1)));
            c.drawBitmap(pictures[k == 1 ? 2 : 0][i], null, new RectF(a, b, a + s * LONG[i], b + s), p);
            if (down) {
                p.setColor(Stuff.clear(color(R.color.red), seen));
                c.drawRoundRect(a + s * .1f, b + s * .5f - d, a + s * (LONG[i] - .1f), b + s * .5f + d, d, d, p);
            }
        }
        p.setAlpha(255);
    }

    // -- hiding

    private static int[] squares(int ship, int where) {
        int[] s = new int[LONG[ship]];
        for (int i = 0; i < s.length; i++) s[i] = where % 100 + i * (where >= 100 ? 10 : 1);
        return s;
    }

    private boolean fits(int ship, int where) {
        int along = where >= 100 ? where % 100 / 10 : where % 10;
        if (along + LONG[ship] > 10) return false;
        for (int i = 0; i < 5; i++) {
            if (i == ship || place[i] < 0) continue;
            for (int a : squares(i, place[i])) for (int b : squares(ship, where)) if (a == b) return false;
        }
        return true;
    }

    private void shuffle() {
        place = new int[] {NONE, NONE, NONE, NONE, NONE};
        for (int i = 0; i < 5; i++) {
            int at;
            do at = r.nextInt(200); while (!fits(i, at));
            place[i] = at;
        }
        wake();
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || falling || sent || glow > 0) return super.onTouchEvent(m);
        RectF o = where(place != null ? 0 : 1);
        float x = m.getX() - o.left, y = m.getY() - o.top, s = w / 10;
        boolean in = x >= 0 && y >= 0 && x < w && y < w;
        int cell = in ? (int) (y / s) * 10 + (int) (x / s) : NONE;
        if (place == null) {
            if (m.getActionMasked() == MotionEvent.ACTION_DOWN) return in;
            if (m.getActionMasked() != MotionEvent.ACTION_UP || !in || parts[1].shots[cell] != NONE) return true;
            performClick();
            if (!chosen.remove(Integer.valueOf(cell))) {
                if (chosen.size() == salvo) chosen.remove(0);
                chosen.add(cell);
            }
            sound(Tones.TABLE, .4f, 1);
            feel(false);
            changed.run();
            wake();
            return true;
        }
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (!in) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                gone = 0;
                was = NONE;
                for (int i = 0; i < 5; i++)
                    for (int q : squares(i, place[i]))
                        if (q == cell) {
                            held = i;
                            was = place[i];
                            ox = x - was % 10 * s;
                            oy = y - was % 100 / 10 * s;
                        }
            }
            case MotionEvent.ACTION_MOVE -> {
                gone += Math.abs(x - fx) + Math.abs(y - fy);
                if (held == NONE || gone < 8 * d) break;
                boolean down = place[held] >= 100;
                int a = Math.round(clamp((x - ox) / s, 0, down ? 9 : 10 - LONG[held])), b = Math.round(clamp((y - oy) / s, 0, down ? 10 - LONG[held] : 9));
                int to = b * 10 + a + (down ? 100 : 0);
                if (to != place[held]) feel(false);
                place[held] = to;
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                performClick();
                if (held != NONE && gone < 8 * d) turn(held, cell);
                else if (held != NONE && !fits(held, place[held])) place[held] = was;
                if (held != NONE) sound(Tones.WOOD, .4f, 1);
                held = NONE;
            }
            default -> { }
        }
        fx = x;
        fy = y;
        wake();
        return true;
    }

    private int was;

    /** Turns a ship around the square that was touched, or as near to that as there is room. */
    private void turn(int ship, int cell) {
        boolean down = place[ship] >= 100;
        int best = NONE;
        float least = 1e9f;
        for (int i = 0; i < 100; i++) {
            int to = i + (down ? 0 : 100);
            if (!fits(ship, to)) continue;
            for (int k = 0; k < LONG[ship]; k++) {
                int q = squares(ship, to)[k];
                float far = (float) Math.hypot(q % 10 - cell % 10, q / 10 - cell / 10) + Math.abs(k - (LONG[ship] - 1) / 2f) * .1f;
                if (far < least) {
                    least = far;
                    best = to;
                }
            }
        }
        if (best == NONE) return;
        place[ship] = best;
        feel(false);
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override void tools(Consumer<View> row) {
        if (!turn() || sent) return;
        if (place != null) {
            row.accept(Look.pill(on, Look.SOFT, "Shuffle", () -> {
                shuffle();
                sound(Tones.WOOD, .5f, 1);
            }));
            row.accept(Look.pill(on, Look.FULL, "Ready", () -> {
                if (sent || held != NONE) return;
                sent = true;
                out.accept("hide" + Games.hex(place));
                changed.run();
            }));
        } else if (phase.equals("fire") && flying.length == 0) {
            int left = salvo - chosen.size();
            if (left > 0) {
                row.accept(Look.text(on, chosen.isEmpty() ? "Tap " + salvo + (salvo == 1 ? " square" : " squares") : left + " more", 15, R.color.mid));
            } else {
                row.accept(Look.pill(on, Look.FULL, "Fire", () -> {
                    if (sent) return;
                    sent = true;
                    int[] all = new int[chosen.size()];
                    for (int i = 0; i < all.length; i++) all[i] = chosen.get(i);
                    out.accept(Games.hex(all));
                    changed.run();
                }));
            }
        }
    }

    @Override String say() {
        int[] n = new int[2];
        for (int k = 0; k < 2; k++) for (int s : parts[k].shots) if (s > 0) n[k]++;
        return "You hit " + n[1] + " times and sank " + parts[1].sunk.size() + " ships. They hit " + n[0] + " times and sank "
            + parts[0].sunk.size() + ".";
    }
}
