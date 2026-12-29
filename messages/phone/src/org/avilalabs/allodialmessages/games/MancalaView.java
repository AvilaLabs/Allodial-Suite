package org.avilalabs.allodialmessages;

import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.accessibility.AccessibilityNodeProvider;
import java.util.ArrayList;
import java.util.List;
import org.avilalabs.allodialmessages.Nodes.Node;
import org.json.JSONObject;

/**
 * Mancala: a carved board with stones of glass. Each stone lies where it fell until somebody picks it up. The board stands upright on a
 * phone that does, with our pits on the left and our store below, and lies in a card.
 */
final class MancalaView extends GameView {
    private static final int PITS = 6, ALL = 14, NONE = -1;
    /** The board is 1 wide and so long. Everything on it is given as how far along it is, the way our stones go, and how far across from our side. */
    private static final float LONG = 1.62f, EDGE = .05f, FIRST = .275f, STEP = (LONG - 2 * FIRST) / PITS;
    /** Half of a pit and half of a store, along and across. */
    private static final float PA = .077f, PB = .166f, SA = .088f, SB = .36f;
    private static final float STONE = .077f;
    /** To pick them up, and for one to fall. */
    private static final float LIFT = .26f, FALL = .17f;
    private static final int[] GLASS = {0xff2a9d86, 0xffe2a23a, 0xff3c74bf, 0xffa14f86, 0xffcfe0da, 0xffcc4b42};
    private static final int SHAPES = 3, REST = 0, SOW = 1, TAKE = 2, SWEEP = 3;

    private static final class Stone {
        final int id;
        /** Where it lies, or will. */
        float a, b;
        int level;
        /** On its way: where from, when it leaves, and when it is there. */
        boolean flies, carried;
        float fa, fb, start, land;
        /** Its place in the hand. */
        float ha, hb;

        Stone(int id) { this.id = id; }
    }

    private final List<List<Stone>> pits = new ArrayList<>();
    private final Spring[] raised = new Spring[ALL];
    private final float[] bump = new float[ALL];
    private float s;
    private boolean lying;
    private Bitmap board;
    private Bitmap[] glass, glow;
    private Path[] rims;
    /** What moves now, who does it, and what they did. */
    private int phase, mover, last, taken;
    private float time, until, per;
    private int[] stops = {};
    private int held = NONE, sent = NONE;

    MancalaView(MainActivity on) {
        super(on);
        for (int i = 0; i < ALL; i++) {
            pits.add(new ArrayList<>());
            raised[i] = new Spring(420, 30);
        }
    }

    // -- places

    private boolean wide() {
        Configuration c = on.getResources().getConfiguration();
        return c.screenWidthDp > c.screenHeightDp;
    }

    @Override float high() { return wide() ? 1 / LONG : LONG; }

    @Override float cardHigh() { return 1 / LONG; }

    @Override boolean lies() { return live && !wide(); }

    @Override RectF core() { return new RectF(0, 0, getWidth(), getHeight()); }

    private int me() { return mine() ? 0 : 1; }

    private static int store(int player) { return player * 7 + PITS; }

    private static boolean isStore(int i) { return i % 7 == PITS; }

    /** The middle of a pit or a store. */
    private float along(int i) { return along(i, me()); }

    private float across(int i) { return across(i, me()); }

    private static float along(int i, int me) {
        float a = isStore(i) ? LONG - EDGE - SA - .012f : FIRST + (i % 7 + .5f) * STEP;
        return i / 7 == me ? a : LONG - a;
    }

    private static float across(int i, int me) {
        float b = isStore(i) ? EDGE + SB + .012f : EDGE + PB + .012f;
        return i / 7 == me ? b : 1 - b;
    }

    private float x(float a, float b) { return (lying ? a : b) * s; }

    private float y(float a, float b) { return (lying ? 1 - b : a) * s; }

    private RectF box(int i) { return box(i, me()); }

    private RectF box(int i, int me) {
        float ra = isStore(i) ? SA : PA, rb = isStore(i) ? SB : PB, x = x(along(i, me), across(i, me)), y = y(along(i, me), across(i, me));
        float rx = (lying ? ra : rb) * s, ry = (lying ? rb : ra) * s;
        return new RectF(x - rx, y - ry, x + rx, y + ry);
    }

    // -- the wood and the glass

    @Override void fit(float w, float h) {
        lying = w > h;
        s = lying ? h : w;
        int size = Math.max(6, Math.round(STONE * 1.06f * s));
        glass = new Bitmap[GLASS.length * SHAPES];
        for (int i = 0; i < glass.length; i++) {
            int k = i;
            glass[i] = Stuff.kept("glass" + size + "," + i, () -> gem(size, GLASS[k / SHAPES], k % SHAPES));
        }
        glow = new Bitmap[GLASS.length];
        for (int i = 0; i < glow.length; i++) {
            int color = Stuff.shade(GLASS[i], .3f);
            glow[i] = Stuff.kept("glow" + i, () -> glow(color));
        }
        // The pits are the same for both, so the board is too.
        board = Stuff.kept("mancala" + (int) w + "," + (int) h + dark + live, () -> carve((int) w, (int) h));
        // Ours are always at the same place, whoever we are.
        rims = new Path[PITS];
        for (int i = 0; i < PITS; i++) rims[i] = rim(box(i, 0));
    }

    private static final float BEND = 2.6f, GLOSS = .16f;

    private static Path rim(RectF o) {
        Path q = new Path();
        for (int k = 0; k <= 72; k++) {
            double t = Math.PI * 2 * k / 72, c = Math.cos(t), n = Math.sin(t);
            float x = o.centerX() + o.width() / 2 * (float) (Math.signum(c) * Math.pow(Math.abs(c), 2 / BEND));
            float y = o.centerY() + o.height() / 2 * (float) (Math.signum(n) * Math.pow(Math.abs(n), 2 / BEND));
            if (k == 0) q.moveTo(x, y);
            else q.lineTo(x, y);
        }
        q.close();
        return q;
    }

    /** One piece of wood with fourteen hollows, dot by dot. */
    private Bitmap carve(int w, int h) {
        float less = live ? 1.6f : 1;
        int ww = Math.max(8, (int) (w / less)), hh = Math.max(8, (int) (h / less));
        // The grain goes along the board.
        int color = dark ? 0xff6a4d39 : 0xffbf9062, gw = Math.min(ww, hh), gh = Math.max(ww, hh);
        Bitmap wood = Bitmap.createScaledBitmap(Stuff.wood(gw, gh, color, 17, d / less), gw, gh, true);
        int[] grain = new int[wood.getWidth() * wood.getHeight()], px = new int[ww * hh];
        wood.getPixels(grain, 0, wood.getWidth(), 0, 0, wood.getWidth(), wood.getHeight());
        RectF[] o = new RectF[ALL];
        for (int i = 0; i < ALL; i++) {
            o[i] = box(i, 0);
            o[i].set(o[i].left / less, o[i].top / less, o[i].right / less, o[i].bottom / less);
        }
        float one = s / less, round = live ? .075f * one : 0, soft = .024f * one;
        int gs = wood.getWidth();
        float[] flat = Stuff.level(GLOSS);
        for (int y = 0; y < hh; y++) {
            for (int x = 0; x < ww; x++) {
                int at = grain[w > h ? x * gs + y : y * gs + x];
                if (live) {
                    float ex = Math.max(0, Math.abs(x + .5f - ww / 2f) - (ww / 2f - round)), ey = Math.max(0, Math.abs(y + .5f - hh / 2f) - (hh / 2f - round));
                    if (ex > 0 || ey > 0) {
                        float far = (float) Math.hypot(ex, ey), in = round - far, a = clamp(in + .5f, 0, 1);
                        if (a == 0) continue;
                        if (in < soft) {
                            float k = (float) Math.pow(clamp(1 - in / soft, 0, 1), 1.5) * 1.2f / far;
                            px[y * ww + x] = Stuff.lit(at, ex * k * Math.signum(x - ww / 2f), ey * k * Math.signum(y - hh / 2f), 1, GLOSS, 1, a);
                            continue;
                        }
                    }
                }
                px[y * ww + x] = Stuff.dot(at, flat[0], flat[1], 1);
            }
        }
        for (RectF b : o) hollow(px, grain, gs, ww, hh, w > h, b);
        return Stuff.of(px, ww, hh);
    }

    /** One hollow with its rim. Everything that only depends on the row or on the column is worked out once. */
    private static void hollow(int[] px, int[] grain, int gs, int ww, int hh, boolean wide, RectF b) {
        float rx = b.width() / 2, ry = b.height() / 2, mx = b.centerX(), my = b.centerY();
        int left = Math.max(0, (int) (mx - rx * 1.06f)), right = Math.min(ww, (int) (mx + rx * 1.06f) + 1);
        int top = Math.max(0, (int) (my - ry * 1.06f)), bottom = Math.min(hh, (int) (my + ry * 1.06f) + 1);
        float[] slope = new float[right - left], sum = new float[right - left];
        for (int x = left; x < right; x++) {
            float u = (x + .5f - mx) / rx, k = (float) Math.pow(Math.abs(u), BEND - 1);
            slope[x - left] = k / rx * Math.signum(u);
            sum[x - left] = k * Math.abs(u);
        }
        for (int y = top; y < bottom; y++) {
            float v = (y + .5f - my) / ry, l = (float) Math.pow(Math.abs(v), BEND - 1), down = l / ry * Math.signum(v), rest = l * Math.abs(v);
            for (int x = left; x < right; x++) {
                float all = sum[x - left] + rest;
                if (all > 1.14f || all < 1e-6f) continue;
                float q = (float) Math.pow(all, 1 / BEND);
                if (q > 1.05f) continue;
                // Away from the middle, straight across the rim.
                float gx = slope[x - left], gy = down, g = Math.max(1e-6f, (float) Math.sqrt(gx * gx + gy * gy)), k, dim = 1;
                gx /= g;
                gy /= g;
                // The edge was rounded by hand.
                if (q > 1) k = (1 - (q - 1) / .05f) * .5f;
                else {
                    k = 1.75f * (float) Math.pow(q, 2.4) * (1 - .55f * smooth((q - .9f) / .1f));
                    // The wall next to the lamp keeps the light from the floor.
                    float near = clamp(-(gx * .6f + gy * .78f) + .12f, 0, 1);
                    dim = 1 - .24f * smooth((1 - q) / .3f) - .30f * near * smooth((q - .25f) / .6f) * smooth((1 - q) / .06f);
                }
                px[y * ww + x] = Stuff.lit(grain[wide ? x * gs + y : y * gs + x], -gx * k, -gy * k, 1, GLOSS, dim, 1);
            }
        }
    }

    /** A flat drop of glass. The light goes in above on the left and comes out below on the right. */
    private static Bitmap gem(int size, int color, int shape) {
        int[] px = new int[size * size];
        float m = size / 2f, r = color >> 16 & 255, g = color >> 8 & 255, b = color & 255;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                float u = (x + .5f - m) / m, v = (y + .5f - m) / m, l = (float) Math.hypot(u, v), t = (float) Math.atan2(v, u);
                float out = .93f + .045f * (float) Math.cos(2 * t + shape * 2.1f) + .02f * (float) Math.cos(3 * t + shape * 1.3f), q = l / out;
                float edge = clamp((1 - q) * m * out + .5f, 0, 1);
                if (edge <= 0) continue;
                float through = clamp(.5f + .62f * (u * .6f + v * .78f), 0, 1);
                float light = .46f + .62f * through * through - .36f * smooth((q - .8f) / .2f) * (1 - .6f * through);
                // The lamp on it, its picture on the other side, and the rim where that breaks.
                float hu = u + .30f, hv = (v + .42f) * 1.35f, lamp = (float) Math.exp(-(hu * hu + hv * hv) / .028f) * 235;
                float ou = u - .30f, ov = v - .38f, back = (float) Math.exp(-(ou * ou + ov * ov) / .09f) * 74;
                float sheen = (float) Math.exp(-(hu * hu + hv * hv) / .3f) * 26;
                Stuff.put(px, y * size + x, Math.min(255, r * light + lamp + sheen + back * (.35f + r / 400)),
                    Math.min(255, g * light + lamp + sheen + back * (.35f + g / 400)),
                    Math.min(255, b * light + lamp + sheen + back * (.35f + b / 400)), edge * .96f);
            }
        }
        return Stuff.of(px, size, size);
    }

    /** The light that a stone lets through. */
    private static Bitmap glow(int color) {
        int n = 32;
        int[] px = new int[n * n];
        for (int i = 0; i < n * n; i++) {
            float u = (i % n + .5f) / n * 2 - 1, v = (i / n + .5f) / n * 2 - 1;
            px[i] = Stuff.clear(color, .75f * smooth(1 - (float) Math.hypot(u, v)));
        }
        return Stuff.of(px, n, n);
    }

    // -- heaps

    private static float chance(int n) {
        n = (n ^ n >>> 15) * 0x2c1b3c6d;
        n = (n ^ n >>> 12) * 0x297a2d39;
        return ((n ^ n >>> 15) & 0xffff) / 65536f;
    }

    /** Lays a stone down where there is room, and on the others if there is none. The same stones always end up lying the same. */
    private void lay(int pit, Stone st) {
        List<Stone> heap = pits.get(pit);
        boolean store = isStore(pit);
        float ra = (store ? SA : PA) - STONE * .62f, rb = (store ? SB : PB) - STONE * .72f, best = Float.MAX_VALUE;
        // As seen by whoever has it, so that it doesn't matter who looks.
        float ca = along(pit), cb = across(pit);
        int turn = pit / 7 == me() ? 1 : -1;
        for (int k = 0; k < 34; k++) {
            int seed = st.id * 7919 + pit * 104729 + k * 1299709;
            double t = chance(seed) * Math.PI * 2;
            float far = (float) Math.sqrt(chance(seed + 1)), u = (float) Math.cos(t) * far, v = (float) Math.sin(t) * far;
            float a = ca + turn * u * ra, b = cb + turn * v * rb, cost = far * far * (store ? .05f : .3f);
            int level = 0;
            for (Stone o : heap) {
                float gap = (float) Math.hypot(o.a - a, o.b - b) / STONE;
                if (gap >= .95f) continue;
                cost += (.95f - gap) * (.95f - gap) * 3 + (gap < .45f ? 1.5f : 0);
                if (gap < .8f) level = Math.max(level, o.level + 1);
            }
            cost += level * .16f;
            if (cost >= best) continue;
            best = cost;
            st.a = a;
            st.b = b;
            st.level = level;
        }
        heap.add(st);
    }

    private void read(JSONObject v) {
        String[] all = v.optString("pits").split(",", -1);
        for (int i = 0; i < ALL; i++) {
            pits.get(i).clear();
            if (all.length == ALL && !all[i].isEmpty()) for (String x : all[i].split("\\.")) lay(i, new Stone(Integer.parseInt(x)));
            bump[i] = 0;
        }
        phase = REST;
    }

    @Override void rest() {
        read(v);
        sent = NONE;
        held = NONE;
        for (Spring r : raised) r.to = 0;
    }

    // -- a move

    /** Our own move is still on its way when it comes back from the rules. */
    @Override boolean shown(Step st) { return st.mine && sent == st.move[0] && phase == REST; }

    @Override void go(Step st) {
        if (st.mine && sent == st.move[0]) return;
        read(st.before);
        play(st.move[0], st.mine == st.first ? 0 : 1);
    }

    private void play(int pit, int player) {
        mover = player;
        last = pit;
        taken = 0;
        int at = player * 7 + pit;
        List<Stone> hand = new ArrayList<>(pits.get(at));
        pits.get(at).clear();
        raised[at].set(0);
        per = clamp(1.5f / Math.max(1, hand.size()), .1f, .23f);
        time = 0;
        phase = SOW;
        stops = new int[hand.size() + 1];
        stops[0] = at;
        float ca = along(at), cb = across(at);
        for (int k = 0; k < hand.size(); k++) {
            at = (at + 1) % ALL;
            if (at == store(1 - player)) at = (at + 1) % ALL;
            stops[k + 1] = at;
            Stone st = hand.get(k);
            st.fa = st.a - ca;
            st.fb = st.b - cb;
            // Close together, and the one that falls next is below.
            double t = k * 2.4;
            float far = STONE * .42f * (float) Math.sqrt(k);
            st.ha = far * (float) Math.cos(t);
            st.hb = far * (float) Math.sin(t);
            st.flies = st.carried = true;
            st.start = LIFT + k * per + per * .45f;
            st.land = st.start + FALL;
            lay(at, st);
        }
        sound(Tones.GLASS, .35f, .8f);
        feel(false);
        wake();
    }

    /** What comes after the last stone has landed. */
    private void next() {
        int end = stops[stops.length - 1];
        if (phase == SOW) {
            boolean own = !isStore(end) && end / 7 == mover && pits.get(end).size() == 1;
            int across = 12 - end;
            if (own && !pits.get(across).isEmpty()) {
                taken = pits.get(across).size() + 1;
                time = 0;
                phase = TAKE;
                until = .16f;
                send(end, store(mover), .055f);
                send(across, store(mover), .055f);
                feel(true);
                return;
            }
        }
        if (phase != SWEEP) {
            if (side(0) == 0 || side(1) == 0) {
                if (side(0) + side(1) > 0) {
                    time = 0;
                    phase = SWEEP;
                    until = .3f;
                    for (int i = 0; i < ALL; i++) if (!isStore(i)) send(i, store(i / 7), .045f);
                    return;
                }
            } else if (end == store(mover)) {
                feel(true);
            }
        }
        // With one side empty it is over, and nobody goes again.
        boolean swept = side(0) == 0 || side(1) == 0;
        phase = REST;
        boolean again = end == store(mover) && !swept, ours = mover == me();
        if (!ours)
            announce(name() + " played pit " + (last + 1) + (taken > 0 ? " and took " + taken + " stones" : "") + (again ? " and goes again" : ""));
        else if (taken > 0) announce("You took " + taken + " stones");
        ended();
    }

    /** How many are left in the pits of one side. */
    private int side(int player) {
        int n = 0;
        for (int i = player * 7; i < store(player); i++) n += pits.get(i).size();
        return n;
    }

    private String name() { return who.isEmpty() ? "They" : who; }

    /** All stones of one pit fly to another, one after the other. */
    private void send(int from, int to, float step) {
        List<Stone> all = new ArrayList<>(pits.get(from));
        pits.get(from).clear();
        for (Stone st : all) {
            st.fa = st.a;
            st.fb = st.b;
            st.flies = true;
            st.carried = false;
            st.start = until;
            st.land = until + .44f;
            until += step;
            lay(to, st);
        }
        if (!all.isEmpty()) until += .02f;
    }

    private float landing() {
        float most = 0;
        for (List<Stone> h : pits) for (Stone st : h) if (st.flies) most = Math.max(most, st.land);
        return most;
    }

    @Override boolean tick(float dt) {
        boolean more = false;
        for (int i = 0; i < ALL; i++) {
            more |= raised[i].tick(dt);
            if (bump[i] > 0) {
                bump[i] = Math.max(0, bump[i] - dt / .22f);
                more = true;
            }
        }
        // Without motion all of it happens at once.
        do {
            if (phase == REST) return more;
            time += dt;
            int landed = 0;
            for (int i = 0; i < ALL; i++) {
                for (Stone st : pits.get(i)) {
                    if (!st.flies || time < st.land) continue;
                    st.flies = false;
                    bump[i] = 1;
                    // Two at the same moment are one sound.
                    if (landed++ > 0) continue;
                    sound(Tones.GLASS, isStore(i) ? .55f : .45f, (isStore(i) ? .84f : .96f) + .035f * (st.id % 5) + .05f * Math.min(3, st.level));
                    feel(false);
                }
            }
            if (time > landing() + (phase == SOW ? .10f : .04f)) next();
        } while (dt >= 1);
        return true;
    }

    // -- how it looks

    private final float[] place = new float[3];

    /** Where a stone is: along, across, and how high over the wood. */
    private void where(Stone st) {
        place[0] = st.a;
        place[1] = st.b;
        place[2] = 0;
        if (!st.flies) return;
        if (!st.carried) {
            float t = smooth((time - st.start) / (st.land - st.start));
            place[0] = mix(st.fa, st.a, t);
            place[1] = mix(st.fb, st.b, t);
            place[2] = 1.7f * (float) Math.sin(Math.PI * t);
            return;
        }
        float up = smooth(time / (LIFT * .8f)), t = Math.min(time, st.start);
        // The hand goes from pit to pit and slows down a little over each.
        float along = clamp((t - LIFT) / per + .55f, 0, stops.length - 1);
        int k = Math.min(stops.length - 2, (int) along);
        float part = smooth(along - k), ha = mix(along(stops[k]), along(stops[k + 1]), part), hb = mix(across(stops[k]), across(stops[k + 1]), part);
        place[0] = ha + mix(st.fa, st.ha, up);
        place[1] = hb + mix(st.fb, st.hb, up);
        place[2] = up;
        if (time <= st.start) return;
        float f = (time - st.start) / (st.land - st.start);
        place[0] = mix(place[0], st.a, out(f));
        place[1] = mix(place[1], st.b, out(f));
        place[2] = 1 - f * f;
    }

    private void stone(Canvas c, Stone st, float raise) {
        where(st);
        float z = place[2] + raise, x = x(place[0], place[1]), y = y(place[0], place[1]), one = STONE * s;
        float r = one * .53f * (1 + .16f * z), base = st.flies ? 0 : st.level * .035f * one;
        Stuff.shadow(c, x + one * (.10f + .30f * z), y + one * (.15f + .42f * z), r * (1.22f + .3f * z), r * (1.22f + .3f * z), .55f - .22f * Math.min(1, z));
        if (z < .5f) {
            // Some light goes through it onto the wood.
            p.setColor(Stuff.clear(-1, 1 - 2 * z));
            float g = one * .52f, u = x + one * .20f, v = y + one * .27f;
            BOX.set(u - g, v - g, u + g, v + g);
            c.drawBitmap(glow[st.id % GLASS.length], null, BOX, p);
        }
        p.setColor(-1);
        float h = one * .34f * z + base;
        BOX.set(x - r, y - r - h, x + r, y + r - h);
        c.drawBitmap(glass[st.id % GLASS.length * SHAPES + st.id / GLASS.length % SHAPES], null, BOX, p);
    }

    private final RectF BOX = new RectF();

    @Override void paint(Canvas c) {
        if (board == null || glass == null) return;
        p.setColor(-1);
        BOX.set(0, 0, getWidth(), getHeight());
        c.drawBitmap(board, null, BOX, p);
        boolean ours = turn() && phase == REST && sent == NONE;
        for (int i = 0; ours && i < PITS; i++) {
            int k = me() * 7 + i;
            if (pits.get(k).isEmpty()) continue;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth((k == held ? 2.6f : 1.6f) * d);
            p.setColor(Stuff.clear(0xffffe2ae, k == held ? .95f : .5f));
            c.drawPath(rims[i], p);
            p.setStyle(Paint.Style.FILL);
        }
        for (int i = 0; i < ALL; i++)
            for (Stone st : pits.get(i)) if (!st.flies) stone(c, st, raised[i].at);
        // What is in the air is over everything. The next one to fall is the lowest.
        for (int i = 0; i < 2; i++)
            for (List<Stone> h : pits)
                for (int k = h.size() - 1; k >= 0; k--) if (h.get(k).flies && time > h.get(k).start == (i == 0)) stone(c, h.get(k), 0);
        if (s > 140 * d) for (int i = 0; i < ALL; i++) count(c, i, ours);
    }

    /** How many there are, burned into the wood. */
    private void count(Canvas c, int i, boolean ours) {
        int n = 0;
        for (Stone st : pits.get(i)) if (!st.flies) n++;
        boolean store = isStore(i), mine = i / 7 == me();
        float a = along(i), b = store ? (mine ? .895f : .105f) : mine ? .453f : .547f;
        float size = s * (store ? .078f : .05f) * (1 + .22f * bump[i]), x = x(a, b), y = y(a, b);
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(size);
        float down = y - (p.ascent() + p.descent()) / 2, seen = store || ours && mine ? .92f : .62f;
        String t = "" + n;
        p.setColor(dark ? Stuff.clear(0, .55f) : Stuff.clear(-1, .30f));
        c.drawText(t, x, down + (dark ? -.8f : .8f) * d, p);
        p.setColor(Stuff.clear(dark ? 0xfff2dfc6 : 0xff38220f, seen));
        c.drawText(t, x, down, p);
        p.setTextAlign(Paint.Align.LEFT);
    }

    // -- the finger

    private int find(float x, float y) {
        for (int i = me() * 7; i < me() * 7 + PITS; i++) {
            RectF o = box(i);
            float more = STEP * s / 2 - (lying ? o.width() : o.height()) / 2;
            // Its number belongs to it.
            o.inset(-more, -more);
            if (lying) o.top -= .06f * s;
            else o.right += .06f * s;
            if (o.contains(x, y) && !pits.get(i).isEmpty()) return i;
        }
        return NONE;
    }

    private void hold(int pit) {
        if (pit == held) return;
        if (held != NONE) raised[held].to = 0;
        held = pit;
        if (pit == NONE) return;
        raised[pit].to = .45f;
        feel(false);
        sound(Tones.GLASS, .16f, 1.25f);
    }

    private void choose(int pit) {
        if (!turn() || phase != REST || sent != NONE || pits.get(pit).isEmpty()) return;
        sent = pit % 7;
        play(sent, me());
        out.accept(Games.hex(sent));
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || phase != REST || sent != NONE) return super.onTouchEvent(m);
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                getParent().requestDisallowInterceptTouchEvent(true);
                hold(find(m.getX(), m.getY()));
            }
            case MotionEvent.ACTION_UP -> {
                int pit = held;
                hold(NONE);
                if (pit != NONE) {
                    performClick();
                    choose(pit);
                }
            }
            default -> hold(NONE);
        }
        wake();
        return true;
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    // -- for somebody who can't see it

    private String held(int player) {
        int n = pits.get(store(player)).size();
        return n == 0 ? "nothing" : stones(n);
    }

    private static String stones(int n) { return n == 0 ? "empty" : n == 1 ? "1 stone" : n + " stones"; }

    private final Nodes nodes = new Nodes(this, to -> {
        if (!live || s == 0) return;
        boolean ours = turn() && phase == REST && sent == NONE;
        for (int side = 0; side < 2; side++) {
            int from = (side == 0 ? me() : 1 - me()) * 7;
            for (int i = from; i <= from + PITS; i++) {
                int pit = i, n = pits.get(i).size();
                String name = side == 0 ? "Your " : name() + ", ";
                to.add(new Node(box(i), name + (isStore(i) ? "store, " : "pit " + (i - from + 1) + ", ") + stones(n),
                    ours && side == 0 && !isStore(i) && n > 0 ? () -> choose(pit) : null));
            }
        }
    });

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return live ? nodes : null; }

    @Override protected boolean dispatchHoverEvent(MotionEvent m) { return live && nodes.hover(m) || super.dispatchHoverEvent(m); }

    @Override String say() {
        return "You have " + held(me()) + " in your store, they have " + held(1 - me()) + ".";
    }
}
