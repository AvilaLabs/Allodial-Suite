package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityNodeProvider;
import java.util.Arrays;
import java.util.function.Consumer;
import org.avilalabs.allodialmessages.Nodes.Node;
import org.json.JSONObject;

/**
 * Liar's dice on felt. Two leather cups stand on the dice, theirs above and ours below. Ours can be lifted at any time, and theirs only when
 * somebody was called a liar. Everything is measured in widths of the felt.
 */
final class LiarView extends GameView {
    private static final float CUP = .165f, DIE = .082f, THEIRS = .215f, OURS = .785f, ASIDE = .33f;
    /** Under the felt: the numbers to choose from, and how many. */
    private static final float FACES = 1.105f, COUNT = 1.27f, HIGH = 1.35f;
    private static final int REST = 0, BID = 1, CALL = 2, LIFT = 3, SHAKE = 4;
    private static final int ANGLES = 7;
    private static final String[] NAMES = {"", "ones", "twos", "threes", "fours", "fives", "sixes"},
        ONE = {"", "one", "two", "three", "four", "five", "six"};

    private String phase = "mix";
    private int[] ours = {}, theirs = {};
    private int left = 5, theirLeft = 5, round = 1;
    /** The last bid: how many, of what, and 1 if it is ours. */
    private int[] bid = {};
    private boolean seen;
    private Bitmap felt, cup;
    private Bitmap[] dice;
    private float s;
    private final Spring open = new Spring(170, 21), theirOpen = new Spring(170, 21), arrives = new Spring(210, 21);
    /** Our cup stays beside the dice until it is tapped again. */
    private boolean stays, pressed;
    private long since;
    /** What is being shown. */
    private int doing = REST, counted, matches;
    private float time;
    private boolean lostIsOurs, dropped;
    private JSONObject after = new JSONObject();
    private int count = 1, face = 2;
    private String sent = "";
    private int rattled;
    private final RectF box = new RectF();

    LiarView(MainActivity on) {
        super(on);
        arrives.set(1);
    }

    @Override float high() { return HIGH; }

    @Override float cardHigh() { return 1; }

    @Override RectF core() { return new RectF(0, 0, getWidth(), getWidth()); }

    /** The cups are worth watching. A tap ends it. */
    @Override boolean quick() { return false; }

    // -- leather and ivory

    @Override void fit(float w, float h) {
        int size = (int) w;
        s = w;
        felt = Letters.felt(size, dark, live ? 24 * d : 0, d);
        int c = Math.max(12, Math.round(CUP * 2 * w)), n = Math.max(6, Math.round(DIE * 1.42f * w));
        cup = Stuff.kept("leather" + c + dark, () -> leather(c, dark ? 0xff6e4330 : 0xff8a5236));
        dice = new Bitmap[6 * ANGLES];
        for (int i = 0; i < dice.length; i++) {
            int k = i;
            dice[i] = Stuff.kept("die" + n + "," + i, () -> die(n, k / ANGLES + 1, (k % ANGLES) * 90f / ANGLES));
        }
    }

    /** A cup that stands upside down, seen from above. */
    private static Bitmap leather(int size, int color) {
        int[] px = new int[size * size];
        float m = size / 2f, grain = 140f / size;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                float a = (x + .5f - m) / m, b = (y + .5f - m) / m, r = (float) Math.sqrt(a * a + b * b);
                if (r > 1.02f || r < 1e-4f) continue;
                // The rim, the wall, and the bottom with a seam around it.
                float slope = r > .93f ? 2.2f * (r - .90f) / .1f
                    : r > .66f ? 1.25f * smooth((r - .66f) / .08f)
                    : r > .60f ? -.45f * smooth((.66f - r) / .03f) * smooth((r - .60f) / .03f)
                    : .10f * r;
                float n = Stuff.noise(x * grain, y * grain), nx = n - Stuff.noise((x + 1) * grain, y * grain), ny = n - Stuff.noise(x * grain, (y + 1) * grain);
                double t = Math.atan2(b, a) * 40 / Math.PI;
                boolean stitch = Math.abs(r - .63f) < .012f && t - Math.floor(t) < .62;
                px[y * size + x] = Stuff.lit(stitch ? 0xffe0c39a : color, a / r * slope + nx * 1.1f, b / r * slope + ny * 1.1f, 1, .30f,
                    r > .74f ? .86f : 1, (1 - r) * m + .5f);
            }
        }
        return Stuff.of(px, size, size);
    }

    /** One die from above, turned by so many degrees. The light stays where it is. */
    private static Bitmap die(int size, int face, float turned) {
        int[] px = new int[size * size];
        float m = size / 2f, c = (float) Math.cos(Math.toRadians(turned)), n = (float) Math.sin(Math.toRadians(turned)), half = .69f, round = .2f;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                float a = (x + .5f - m) / m, b = (y + .5f - m) / m, u = a * c + b * n, v = b * c - a * n;
                float qx = Math.max(0, Math.abs(u) - half + round), qy = Math.max(0, Math.abs(v) - half + round), out = (float) Math.hypot(qx, qy);
                float alpha = (round - out) * m + .5f;
                if (alpha <= 0) continue;
                float nu = 0, nv = 0;
                int color = 0xfff4ecdc;
                if (out > 0) {
                    float k = (float) Math.pow(out / round, 2.2) * 1.5f / out;
                    nu = qx * k * Math.signum(u);
                    nv = qy * k * Math.signum(v);
                }
                for (int i = 0; i < 9; i++) {
                    if (!spot(face, i)) continue;
                    float r = face == 1 ? .21f : .135f, pu = u - (i % 3 - 1) * .36f, pv = v - (i / 3 - 1) * .36f, far = (float) Math.hypot(pu, pv);
                    if (far > r + 1 / m) continue;
                    // Small hollows. The one that counts as everything is red.
                    float ink = clamp((r - far) * m + .5f, 0, 1);
                    color = Stuff.blend(color, face == 1 ? 0xffb8322b : 0xff25272a, ink);
                    if (far > 1e-3f) {
                        nu -= pu / far * ink * .9f * (far / r);
                        nv -= pv / far * ink * .9f * (far / r);
                    }
                }
                px[y * size + x] = Stuff.lit(color, nu * c - nv * n, nu * n + nv * c, 1, .5f, 1, alpha);
            }
        }
        return Stuff.of(px, size, size);
    }

    /** Whether there is a spot at one of nine places. */
    private static boolean spot(int face, int i) {
        return switch (i) {
            case 0, 8 -> face > 1;
            case 2, 6 -> face > 3;
            case 3, 5 -> face == 6;
            case 4 -> face % 2 == 1;
            default -> false;
        };
    }

    // -- how it stands

    private void read(JSONObject v) {
        phase = v.optString("phase", "mix");
        ours = Games.numbers(v.optString("mine"));
        int[] l = Games.numbers(v.optString("left"));
        if (l.length == 2) {
            left = l[0];
            theirLeft = l[1];
        }
        round = Math.max(1, v.optInt("round", 1));
        String bids = v.optString("bids");
        bid = bids.isEmpty() ? new int[0] : Games.numbers(bids.substring(bids.lastIndexOf(' ') + 1));
        theirs = new int[0];
        seen = false;
        doing = REST;
        time = 0;
        if (phase.equals("over")) lie(v);
    }

    /** Both cups are off, and all dice can be seen. */
    private void lie(JSONObject v) {
        ours = Games.numbers(v.optString("was_mine"));
        theirs = Games.numbers(v.optString("was_theirs"));
        bid = Games.numbers(v.optString("was"));
        matches = v.optInt("was_count");
        lostIsOurs = v.optString("was_lost").equals("1");
        counted = matches;
        dropped = true;
        seen = true;
    }

    @Override void rest() {
        read(v);
        sent = "";
        pressed = false;
        arrives.set(1);
        aside();
        theirOpen.to = seen ? 1 : 0;
        raise();
        changed.run();
    }

    /** Whether our cup should be beside our dice. In a card it stays on them, as somebody else could be looking. */
    private void aside() { open.to = seen || pressed || (live ? stays : e.has("all")) && !phase.equals("mix") ? 1 : 0; }

    // -- moves

    private static boolean lifts(Step st) {
        return st.before.optString("phase").equals("show") && st.after.has("was") && !st.after.optString("phase").equals("show");
    }

    private static boolean first(Step st) {
        return st.before.optString("phase").equals("mix") && st.after.optString("phase").equals("bid");
    }

    @Override boolean shown(Step st) {
        if (st.move.length > 2) return !lifts(st) && !first(st);
        return st.mine && sent.equals(Games.hex(st.move)) && doing == REST;
    }

    @Override void go(Step st) {
        if (st.mine && sent.equals(Games.hex(st.move))) return;
        read(st.before);
        aside();
        theirOpen.to = 0;
        after = st.after;
        if (st.move.length == 2) say(st.move[0], st.move[1], st.mine);
        else if (st.move.length == 1) call(st.mine);
        else if (first(st)) shake(after);
        else {
            lie(after);
            counted = 0;
            dropped = false;
            doing = LIFT;
            open.to = theirOpen.to = 1;
            sound(Tones.THUMP, .5f, 1.2f);
        }
    }

    private void say(int n, int f, boolean mine) {
        bid = new int[] {n, f, mine ? 1 : 0};
        doing = BID;
        time = 0;
        arrives.set(0);
        arrives.to = 1;
        sound(Tones.WOOD, .5f, mine ? 1 : .9f);
        feel(false);
        if (!mine) announce(name() + " says " + words(n, f));
        wake();
    }

    private void call(boolean mine) {
        doing = CALL;
        time = 0;
        sound(Tones.THUMP, .9f, .8f);
        feel(true);
        if (!mine) announce(name() + " says that you are lying");
        wake();
    }

    private void shake(JSONObject then) {
        read(then);
        doing = SHAKE;
        rattled = 0;
        open.to = theirOpen.to = 0;
        wake();
    }

    private static final float COUNTS = .75f, EACH = .30f;

    /** When everything is counted. */
    private float verdict() { return COUNTS + EACH * matches + .35f; }

    @Override boolean tick(float dt) {
        boolean more = open.tick(dt) | theirOpen.tick(dt) | arrives.tick(dt);
        if (doing == REST) return more;
        time += dt;
        boolean all = dt >= 1;
        if (doing == BID && (time > .42f || all) || doing == CALL && (time > .95f || all)) {
            doing = REST;
            ended();
        } else if (doing == LIFT) {
            while (counted < matches && (time > COUNTS + EACH * counted || all)) {
                counted++;
                sound(Tones.TICK, .7f, .8f + .09f * counted);
                feel(false);
            }
            if (!dropped && (time > verdict() || all)) {
                dropped = true;
                sound(Tones.DROP, .8f, lostIsOurs ? .8f : 1.1f);
                feel(true);
                announce(told(after, name()));
            }
            if (time > verdict() + 1.7f || all) {
                if (after.optString("phase").equals("over")) {
                    doing = REST;
                    ended();
                } else shake(after);
            }
        } else if (doing == SHAKE) {
            int n = (int) ((time - .30f) / .085f);
            if (n > rattled && time < .95f) {
                rattled = n;
                sound(Tones.DICE, .30f + .12f * (n % 3), .85f + .11f * (n * 5 % 4));
                if (n % 2 == 0) feel(false);
            }
            if (time > 1.12f || all) {
                doing = REST;
                sound(Tones.THUMP, .5f, 1.1f);
                aside();
                ended();
            }
        }
        return true;
    }

    // -- how it looks

    /** Where die `i` lies, away from the middle of the cup. Each round they lie in other places. */
    private float[] place(int i, int of, boolean mine) {
        int seed = round * 31 + (mine ? 7 : 0);
        double t = (i + .3 * ((seed * 7 + i * 13) % 5 - 2) / 5.0) * Math.PI * 2 / Math.max(1, of) + seed % 13;
        float r = of == 1 ? .02f : of == 2 ? .055f : .091f + .004f * ((seed + i * 3) % 3 - 1);
        return new float[] {(float) Math.cos(t) * r, (float) Math.sin(t) * r, (seed * 3 + i * 5) % ANGLES};
    }

    private void die(Canvas c, int f, int angle, float x, float y, float size, float up, float alpha) {
        float r = size * 1.42f / 2 * s * (1 + .12f * up);
        Stuff.shadow(c, (x + size * (.08f + .2f * up)) * s, (y + size * (.13f + .3f * up)) * s, r * 1.02f, r * 1.02f, (.6f - .2f * up) * alpha);
        p.setColor(Stuff.clear(-1, alpha));
        float a = x * s, b = (y - size * .3f * up) * s;
        box.set(a - r, b - r, a + r, b + r);
        c.drawBitmap(dice[(f - 1) * ANGLES + angle], null, box, p);
    }

    /** The dice of one side. When they are counted, those that fit rise one after the other. */
    private void heap(Canvas c, int[] all, float y, boolean mine) {
        // Theirs are counted first.
        int before = 0;
        if (mine) for (int f : theirs) if (fits(f)) before++;
        for (int i = 0; i < all.length; i++) {
            float[] o = place(i, all.length, mine);
            float up = 0, alpha = 1, x = .5f + o[0], v = y + o[1];
            boolean fits = seen && fits(all[i]);
            if (fits && counted > before) {
                float t = doing == LIFT ? clamp((time - COUNTS - EACH * before) / .26f, 0, 1) : 1;
                up = .9f * (float) Math.sin(Math.PI * t);
                p.setColor(Stuff.clear(0xffffd98a, .85f * t));
                c.drawCircle(x * s, (v - DIE * .3f * up) * s, DIE * .74f * s, p);
            }
            if (fits) before++;
            // The die that is lost is the last one, and leaves the table on its own side.
            if (seen && dropped && mine == lostIsOurs && i == all.length - 1) {
                float t = doing == LIFT ? smooth((time - verdict() - .25f) / .5f) : 1;
                v += (mine ? .16f : -.16f) * t;
                alpha = 1 - t;
            }
            if (alpha > 0) die(c, all[i], (int) o[2], x, v, DIE, up, alpha);
        }
    }

    private boolean fits(int f) { return bid.length > 1 && (f == 1 || f == bid[1]); }

    private void cup(Canvas c, float y, float t, boolean mine) {
        float up = (float) Math.sin(Math.PI * clamp(t, 0, 1)) * .55f, x = .5f + ASIDE * (mine ? 1 : -1) * t;
        if (doing == SHAKE && time < .98f) {
            float k = smooth(time / .3f) * smooth((.98f - time) / .15f);
            up = .4f * k;
            x += (float) Math.sin(time * 46 + (mine ? 0 : 1.6f)) * .021f * k;
            y += (float) Math.cos(time * 39 + (mine ? 1 : 0)) * .012f * k;
        }
        float r = CUP * s * (1 + .16f * up);
        Stuff.shadow(c, (x + .018f + .08f * up) * s, (y + .03f + .13f * up) * s, r * 1.2f, r * 1.2f, .72f - .3f * up);
        p.setColor(-1);
        box.set(x * s - r, (y - .05f * up) * s - r, x * s + r, (y - .05f * up) * s + r);
        c.drawBitmap(cup, null, box, p);
    }

    @Override void paint(Canvas c) {
        if (felt == null || dice == null) return;
        p.setColor(-1);
        box.set(0, 0, s, s);
        c.drawBitmap(felt, null, box, p);
        c.save();
        c.clipRect(0, 0, s, s);
        if (theirs.length > 0 && theirOpen.at > .02f) heap(c, theirs, THEIRS, false);
        if (ours.length > 0 && open.at > .02f) heap(c, ours, OURS, true);
        cup(c, THEIRS, theirOpen.at, false);
        cup(c, OURS, open.at, true);
        rest(c, theirLeft, .055f, false);
        rest(c, left, .945f, true);
        middle(c);
        c.restore();
        if (live && choosing()) chooser(c);
    }

    /** How many dice somebody has left, as a row in the corner. */
    private void rest(Canvas c, int n, float y, boolean mine) {
        // Shown as it is before the cups are lifted, until the die is gone.
        if (doing == LIFT && !dropped) n = mine ? ours.length : theirs.length;
        for (int i = 0; i < 5; i++) {
            float x = mine ? .055f + i * .042f : .945f - i * .042f, r = .0135f * s;
            p.setColor(i < n ? 0xe6f4ecdc : 0x26ffffff);
            c.drawRoundRect(x * s - r, y * s - r, x * s + r, y * s + r, r * .45f, r * .45f, p);
        }
    }

    private void text(Canvas c, String t, float x, float y, float size, int color, Paint.Align align) {
        p.setTextAlign(align);
        p.setTextSize(size * s);
        p.setColor(color);
        c.drawText(t, x * s, y * s - (p.ascent() + p.descent()) / 2, p);
        p.setTextAlign(Paint.Align.LEFT);
    }

    /** What is said, between the two cups. */
    private void middle(Canvas c) {
        if (bid.length == 3 && doing != SHAKE) {
            boolean mine = bid[2] == 1, counting = seen && (doing == REST || time > COUNTS * .7f);
            float t = arrives.at, y = mix(mine ? OURS : THEIRS, .5f, t), k = .55f + .45f * t, a = clamp(t * 2, 0, 1);
            // While they are counted, the number is how many there are.
            text(c, "" + (counting ? counted : bid[0]), .455f, y, .145f * k, Stuff.clear(-1, .96f * a), Paint.Align.RIGHT);
            text(c, "\u00d7", .5f, y + .004f, .07f * k, Stuff.clear(-1, .6f * a), Paint.Align.CENTER);
            die(c, bid[1], 0, .60f, y, .115f * k, 0, a);
            if (live) text(c, (mine ? "You" : name()) + (counting ? " said " + bid[0] : ""), .5f, y + .092f, .034f, Stuff.clear(-1, .7f * a), Paint.Align.CENTER);
        }
        // It stays there until the other phone has told what was under its cup.
        if (doing == CALL || doing == REST && (phase.equals("show") || sent.equals("00"))) {
            float t = doing == CALL ? time : 1, k = 1 + 1.3f * (1 - out(t / .22f)), a = clamp(t / .1f, 0, 1);
            float shake = doing == CALL ? (float) Math.sin(t * 60) * .008f * clamp(1 - t / .5f, 0, 1) : 0;
            c.save();
            c.rotate(bid.length == 3 && bid[2] == 0 ? -6 : 6, .5f * s, .5f * s);
            p.setColor(Stuff.clear(0xffbf3b30, .97f * a));
            float w = .235f * k * s, h = .083f * k * s, x = (.5f + shake) * s;
            box.set(x - w, .5f * s - h, x + w, .5f * s + h);
            c.drawRoundRect(box, h * .45f, h * .45f, p);
            text(c, "Liar!", .5f + shake, .5f, .115f * k, Stuff.clear(-1, a), Paint.Align.CENTER);
            c.restore();
        }
    }

    // -- choosing a bid

    private boolean choosing() { return turn() && phase.equals("bid") && doing == REST && sent.isEmpty(); }

    private int all() { return left + theirLeft; }

    private boolean higher(int n, int f) {
        return n >= 1 && n <= all() && f >= 2 && f <= 6 && (bid.length < 2 || n > bid[0] || n == bid[0] && f > bid[1]);
    }

    private boolean any() { return bid.length < 2 || higher(bid[0] + 1, 2) || higher(bid[0], 6); }

    /** The lowest bid from what was chosen that may be made. */
    private void raise() {
        count = Math.max(1, Math.min(count, all()));
        // A new round begins low again.
        if (bid.length == 0 && count > 2) count = 2;
        while (count < all() && !higher(count, face)) count++;
        if (!higher(count, face)) face = 6;
    }

    private float faceX(int f) { return .5f + (f - 4) * .165f; }

    private void chooser(Canvas c) {
        if (!any()) return;
        for (int f = 2; f <= 6; f++) {
            if (f == face) {
                p.setColor(color(R.color.accent));
                float r = .068f * s;
                c.drawRoundRect(faceX(f) * s - r, FACES * s - r, faceX(f) * s + r, FACES * s + r, r * .5f, r * .5f, p);
            }
            boolean can = higher(count, f) || higher(count + 1, f);
            die(c, f, 0, faceX(f), FACES, .094f, 0, can ? 1 : .3f);
        }
        text(c, "" + count, .5f, COUNT, .088f, color(R.color.ink), Paint.Align.CENTER);
        for (int i = -1; i <= 1; i += 2) {
            boolean can = higher(count + i, face);
            float x = (.5f + i * .165f) * s, y = COUNT * s, r = .054f * s, l = .02f * s, h = .0035f * s;
            p.setColor(color(R.color.on));
            c.drawCircle(x, y, r, p);
            p.setColor(Stuff.clear(color(R.color.ink), can ? 1 : .25f));
            c.drawRoundRect(x - l, y - h, x + l, y + h, h, h, p);
            if (i > 0) c.drawRoundRect(x - h, y - l, x + h, y + l, h, h, p);
        }
    }

    private void choose(int n, int f) {
        if (!choosing()) return;
        // Another number may need one more of them.
        if (f != face && !higher(n, f)) n = count + 1;
        if (!higher(n, f)) return;
        count = n;
        face = f;
        feel(false);
        sound(Tones.TICK, .3f, 1 + .06f * f);
        changed.run();
        wake();
    }

    @Override void tools(Consumer<View> row) {
        if (!choosing()) return;
        if (any()) row.accept(Look.pill(on, Look.FULL, "Bid " + words(count, face), () -> {
            if (!choosing() || !higher(count, face)) return;
            sent = Games.hex(count, face);
            say(count, face, true);
            out.accept(sent);
            changed.run();
        }));
        if (bid.length > 1) row.accept(Look.pill(on, any() ? Look.SOFT : Look.FULL, "Liar!", () -> {
            if (!choosing()) return;
            sent = Games.hex(0);
            call(true);
            out.accept(sent);
            changed.run();
        }));
    }

    // -- the finger

    private boolean onCup(float x, float y) { return y > (OURS - CUP * 1.15f) * s && y < s && x > .3f * s; }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!live) return super.onTouchEvent(m);
        float x = m.getX(), y = m.getY();
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if ((doing == REST || doing == BID) && ours.length > 0 && !seen && onCup(x, y)) {
                    getParent().requestDisallowInterceptTouchEvent(true);
                    pressed = true;
                    since = m.getEventTime();
                    if (!stays) sound(Tones.CUP, .3f, .6f);
                    feel(false);
                    aside();
                    wake();
                    return true;
                }
                if (choosing() && y > s) {
                    touch(x / s, y / s);
                    return true;
                }
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (pressed) {
                    pressed = false;
                    // A tap puts it aside or back, and holding it only lifts it for as long.
                    if (m.getActionMasked() == MotionEvent.ACTION_UP && m.getEventTime() - since < 260) {
                        stays = !stays;
                        performClick();
                    }
                    aside();
                    if (open.to == 0) sound(Tones.THUMP, .35f, 1.3f);
                    wake();
                    return true;
                }
                if (choosing() && y > s) return true;
            }
            default -> {
                if (pressed || choosing()) return true;
            }
        }
        return super.onTouchEvent(m);
    }

    private void touch(float x, float y) {
        if (y < (FACES + COUNT) / 2) {
            int f = Math.round((x - .5f) / .165f) + 4;
            if (f >= 2 && f <= 6) choose(count, f);
        } else if (Math.abs(x - .5f) > .08f && Math.abs(x - .5f) < .28f) choose(count + (x > .5f ? 1 : -1), face);
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    // -- in words

    private String name() { return who.isEmpty() ? "They" : who; }

    static String words(int n, int f) { return n + " " + (n == 1 ? ONE[f] : NAMES[f]); }

    /** How the last round went. */
    static String told(JSONObject v, String name) {
        int[] was = Games.numbers(v.optString("was"));
        if (was.length < 2) return "";
        int n = v.optInt("was_count");
        return (n == 0 ? "There were no " + NAMES[was[1]] : (n == 1 ? "There was " : "There were ") + words(n, was[1])) + ". "
            + (v.optString("was_lost").equals("1") ? "You lost a die." : name + " lost a die.");
    }

    private static String list(int[] all) { return all.length == 0 ? "none" : Arrays.toString(all).replaceAll("[\\[\\]]", ""); }

    private final Nodes nodes = new Nodes(this, to -> {
        if (!live || s == 0) return;
        RectF up = new RectF(.2f * s, 0, .8f * s, .4f * s), down = new RectF(.2f * s, .6f * s, .8f * s, s);
        to.add(new Node(up, seen ? name() + " had " + list(theirs) : name() + ", " + theirLeft + (theirLeft == 1 ? " die" : " dice") + " under the cup", null));
        if (bid.length > 1) to.add(new Node(new RectF(.2f * s, .4f * s, .8f * s, .6f * s),
            (bid[2] == 1 ? "You said " : name() + " said ") + words(bid[0], bid[1]), null));
        to.add(new Node(down, ours.length == 0 ? "Your cup" : "Your dice: " + list(ours), null));
        if (!choosing() || !any()) return;
        for (int f = 2; f <= 6; f++) {
            int k = f;
            float r = .08f * s;
            to.add(new Node(new RectF(faceX(f) * s - r, FACES * s - r, faceX(f) * s + r, FACES * s + r), "Bid on " + NAMES[f] + (f == face ? ", chosen" : ""),
                () -> choose(count, k)));
        }
        for (int i = -1; i <= 1; i += 2) {
            int k = i;
            float x = (.5f + i * .165f) * s, r = .07f * s;
            to.add(new Node(new RectF(x - r, COUNT * s - r, x + r, COUNT * s + r), (i < 0 ? "One less" : "One more") + ", now " + count,
                () -> choose(count + k, face)));
        }
    });

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return live ? nodes : null; }

    @Override protected boolean dispatchHoverEvent(MotionEvent m) { return live && nodes.hover(m) || super.dispatchHoverEvent(m); }

    @Override String say() {
        String s = "You have " + left + (left == 1 ? " die" : " dice") + ", they have " + theirLeft + ".";
        return bid.length > 1 ? (bid[2] == 1 ? "You" : name()) + " said " + words(bid[0], bid[1]) + ". " + s : s;
    }
}
