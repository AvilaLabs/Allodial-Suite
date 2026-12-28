package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Shader;
import android.view.MotionEvent;
import org.json.JSONObject;

/** Four in a row: a wooden rack, and lacquered discs that fall behind it. */
final class FourView extends GameView {
    private int[] moves = {}, line = {};
    private boolean first;
    private float one, side, top;
    private Bitmap plate, back;
    private Bitmap[] discs;
    /** The disc on its way: its column, how high it is over its place in rows, and its speed. */
    private int falling = -1;
    private float high, speed;
    private boolean fallsFirst;
    /** What the finger points at. */
    private int over = -1;
    private final Spring hand = new Spring(520, 34);
    private float glow, seen;
    private int sent = -1;

    FourView(MainActivity on) { super(on); }

    @Override float high() { return 7.35f / 7; }

    @Override float cardHigh() { return .8634f; }

    static int mine(boolean dark) { return dark ? 0xff4db294 : 0xff16705b; }

    static int theirs(boolean dark) { return dark ? 0xffe9e4d9 : 0xff2f3033; }

    @Override void fit(float w, float h) {
        side = w * .022f;
        one = (w - 2 * side) / 7;
        top = h - one * 6 - side * 2;
        int size = Math.round(one * .90f);
        // A rim, a groove and a dish.
        Stuff.Profile f = r -> r > .9f ? -1.5f * (r - .9f) * 10 : r > .74f ? (r - .82f) * 7 : r > .68f ? 1.1f : r * .22f;
        discs = new Bitmap[] {Stuff.round("disc", size, mine(dark), .8f, f), Stuff.round("disc", size, theirs(dark), .8f, f)};
        int pw = (int) w, ph = (int) (one * 6 + side * 2);
        int wood = dark ? 0xff57504a : 0xffded3bf;
        plate = Stuff.kept("four" + pw + dark + live, () -> plate(pw, ph, wood));
        back = Stuff.kept("fourback" + pw + dark, () -> Stuff.cloth(pw, ph, dark ? 0xff1c1a18 : 0xffa89d8a, .03f));
    }

    private Bitmap plate(int w, int h, int wood) {
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        float r = live ? side * 2.2f : 0;
        q.setColor(-1);
        c.drawRoundRect(0, 0, w, h, r, r, q);
        q.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        c.drawBitmap(Stuff.wood(w, h, wood, 3, d), null, new android.graphics.RectF(0, 0, w, h), q);
        q.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_ATOP));
        q.setShader(Stuff.lamp(w, h, dark ? .10f : .30f, dark ? .30f : .12f));
        c.drawRect(0, 0, w, h, q);
        q.setShader(null);
        q.setStyle(Paint.Style.STROKE);
        for (int k = 0; k < 2; k++) {
            q.setStrokeWidth(d * 1.4f);
            q.setShader(new LinearGradient(0, 0, w * .3f, h, k == 0 ? 0x66ffffff : 0, k == 0 ? 0 : 0x40000000, Shader.TileMode.CLAMP));
            c.drawRoundRect(d * .7f, d * .7f, w - d * .7f, h - d * .7f, r, r, q);
        }
        for (int i = 0; i < 42; i++) {
            float x = side + (i % 7 + .5f) * one, y = side + (i / 7 + .5f) * one, s = one * .405f;
            // The edge of the hole is round and catches the light on the lower side.
            q.setStrokeWidth(one * .05f);
            q.setShader(new LinearGradient(x - s * .7f, y - s, x + s * .7f, y + s, Stuff.clear(0, dark ? .5f : .26f),
                Stuff.clear(-1, dark ? .22f : .62f), Shader.TileMode.CLAMP));
            c.drawCircle(x, y, s + one * .015f, q);
        }
        q.setShader(null);
        q.setStyle(Paint.Style.FILL);
        q.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
        for (int i = 0; i < 42; i++) c.drawCircle(side + (i % 7 + .5f) * one, side + (i / 7 + .5f) * one, one * .405f, q);
        return b;
    }

    // -- the game

    private void read(JSONObject view, boolean first) {
        moves = Games.numbers(view.optString("moves"));
        line = Games.numbers(view.optString("line"));
        this.first = first;
    }

    @Override void rest() {
        boolean on = line.length == 0;
        int before = moves.length;
        read(v, mine());
        falling = -1;
        sent = -1;
        if (line.length == 0) glow = 0;
        else if (!live || !on && before == moves.length) glow = Math.max(glow, live ? 0 : 1);
        seen = glow;
    }

    @Override boolean shown(Step s) { return s.mine && sent >= 0 && s.move[0] == sent; }

    @Override void go(Step s) {
        read(s.before, s.first);
        line = new int[0];
        glow = 0;
        drop(s.move[0], moves.length % 2 == 0);
    }

    private int count(int column) {
        int n = 0;
        for (int m : moves) if (m == column) n++;
        return n;
    }

    private void drop(int column, boolean first) {
        falling = column;
        fallsFirst = first;
        high = 6.1f - count(column);
        speed = 0;
        wake();
    }

    @Override boolean tick(float dt) {
        boolean more = hand.tick(dt);
        if (falling >= 0) {
            speed += 62 * dt;
            high -= speed * dt;
            if (high <= 0) {
                high = 0;
                float hard = speed / 26;
                if (hard > .06f) {
                    sound(Tones.DROP, clamp(hard, .1f, 1) * .8f, 1 - count(falling) * .012f);
                    feel(false);
                }
                speed *= -.30f;
                if (speed > -1.1f) {
                    int[] all = java.util.Arrays.copyOf(moves, moves.length + 1);
                    all[moves.length] = falling;
                    moves = all;
                    falling = -1;
                    ended();
                }
            }
            more = true;
        }
        if (line.length > 0 && glow < 1) {
            glow = Look.moves() ? Math.min(1, glow + dt / .7f) : 1;
            more = true;
        }
        return more;
    }

    @Override void paint(Canvas c) {
        if (plate == null) return;
        float w = getWidth(), h = getHeight(), s = one * .45f;
        if (turn() && over >= 0) {
            float x = side + (hand.at + .5f) * one, y = top - one * .46f;
            Stuff.shadow(c, x, y + s * .3f, s * 1.3f, s * 1.2f, .22f);
            c.drawBitmap(discs[0], x - s, y - s, null);
        }
        p.setShader(null);
        p.setColor(-1);
        c.save();
        float in = one * .15f;
        c.clipRect(in, 0, w - in, h - in);
        c.drawBitmap(back, null, new android.graphics.RectF(in, top + in, w - in, h - in), p);
        int[] n = new int[7];
        for (int i = 0; i < moves.length; i++) disc(c, moves[i], n[moves[i]]++, 0, i % 2 == 0);
        if (falling >= 0) {
            c.clipRect(0, top - (live ? one * 1.1f : 0), w, h);
            disc(c, falling, n[falling], high, fallsFirst);
        }
        c.restore();
        // The plate throws its shadow on what is behind it.
        for (int i = 0; i < 42; i++) {
            float x = side + (i % 7 + .5f) * one, y = top + side + (i / 7 + .5f) * one, r = one * .43f;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(one * .09f);
            p.setShader(null);
            p.setColor(Stuff.clear(0, .16f));
            c.drawCircle(x + one * .02f, y + one * .045f, r, p);
        }
        p.setStyle(Paint.Style.FILL);
        p.setColor(-1);
        c.drawBitmap(plate, 0, top, p);
        if (turn() && over >= 0) {
            p.setColor(Stuff.clear(-1, dark ? .05f : .16f));
            c.drawRoundRect(side + over * one, top + side * .5f, side + (over + 1) * one, h - side * .5f, side, side, p);
        }
        for (int i = 0; i < line.length; i++) {
            float t = out(glow * 1.9f - i * .22f);
            if (t <= 0) continue;
            float x = side + (line[i] % 7 + .5f) * one, y = h - side - (line[i] / 7 + .5f) * one;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(one * .055f);
            p.setColor(Stuff.clear(-1, .95f * t));
            c.drawCircle(x, y, one * mix(.2f, .375f, t), p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(Stuff.clear(-1, .35f * t * (1 - glow)));
            c.drawCircle(x, y, one * .4f, p);
        }
    }

    private void disc(Canvas c, int column, int row, float over, boolean first) {
        float x = side + (column + .5f) * one, y = getHeight() - side - (row + over + .5f) * one, s = discs[0].getWidth() / 2f;
        c.drawBitmap(discs[first == this.first ? 0 : 1], x - s, y - s, null);
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || falling >= 0 || sent >= 0) return super.onTouchEvent(m);
        int c = (int) clamp((m.getX() - side) / one, 0, 6);
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                getParent().requestDisallowInterceptTouchEvent(true);
                if (c != over) {
                    if (over < 0) hand.set(c);
                    hand.to = c;
                    over = c;
                    feel(false);
                    wake();
                }
            }
            case MotionEvent.ACTION_UP -> {
                over = -1;
                if (count(c) < 6) {
                    performClick();
                    sent = c;
                    first = mine();
                    drop(c, first);
                    out.accept(Games.hex(c));
                }
                wake();
            }
            default -> {
                over = -1;
                wake();
            }
        }
        return true;
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override String say() {
        StringBuilder s = new StringBuilder("From the left.");
        for (int c = 0; c < 7; c++) {
            s.append(" Column ").append(c + 1).append(":");
            boolean any = false;
            for (int i = 0; i < moves.length; i++)
                if (moves[i] == c) {
                    s.append(i % 2 == 0 == first ? " you" : " they");
                    any = true;
                }
            s.append(any ? "." : " empty.");
        }
        return s.toString();
    }
}
