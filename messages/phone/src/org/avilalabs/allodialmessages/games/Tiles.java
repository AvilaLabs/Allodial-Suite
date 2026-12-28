package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.MotionEvent;

/** What the boards of eight by eight squares have in common. Square 0 is the upper left one for whoever began. */
abstract class Tiles extends GameView {
    static final int NONE = -1;

    /** The frame, one square, and what is above and below the board. */
    float edge, one, top;
    Bitmap board;
    /** The finger, and the square it began on. */
    int from = NONE;
    float fx, fy, gone;
    /** How far a piece is lifted. */
    final Spring lift = new Spring(600, 38);
    /** What moves: the squares it goes through, how far it is, and how long it takes. */
    int[] way = {};
    float along, takes;

    Tiles(MainActivity on) { super(on); }

    /** A strip above and one below. */
    float tray() { return .115f; }

    @Override float high() { return 1 + 2 * tray(); }

    @Override float cardHigh() { return 1; }

    @Override RectF core() { return new RectF(0, getWidth() * tray(), getWidth(), getWidth() * (1 + tray())); }

    @Override void fit(float w, float h) {
        top = live ? w * tray() : 0;
        edge = live ? w * .028f : 0;
        one = (w - 2 * edge) / 8;
        board = Stuff.kept(getClass().getSimpleName() + (int) w + dark + live, () -> board((int) w));
        cut(Math.round(one));
    }

    /** Makes the pieces for squares of this size. */
    abstract void cut(int size);

    Bitmap board(int w) {
        int light = dark ? 0xffa39d8d : 0xffeae2cf, deep = dark ? 0xff3b5a4e : 0xff64897a;
        Bitmap b = Bitmap.createBitmap(w, w, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        frame(c, q, w);
        Bitmap[] wood = {Stuff.wood(w, w, light, 21, d), Stuff.wood(w, w, deep, 33, d)};
        int side = Math.round(one / w * wood[0].getWidth());
        for (int i = 0; i < 64; i++) {
            int x = i % 8, y = i / 8, a = (x * 37 + y * 61) % 7 * (wood[0].getWidth() - side) / 7, e = (x * 23 + y * 47) % 5 * (wood[0].getHeight() - side) / 5;
            c.drawBitmap(wood[(x + y) % 2], new Rect(a, e, a + side, e + side),
                new RectF(edge + x * one, edge + y * one, edge + (x + 1) * one, edge + (y + 1) * one), q);
        }
        light(c, q, w);
        return b;
    }

    /** The wood around the board. */
    void frame(Canvas c, Paint q, int w) {
        if (edge == 0) return;
        android.graphics.Path r = new android.graphics.Path();
        r.addRoundRect(0, 0, w, w, edge * 1.3f, edge * 1.3f, android.graphics.Path.Direction.CW);
        c.clipPath(r);
        c.drawBitmap(Stuff.wood(w, w, dark ? 0xff3d3835 : 0xffc4b69f, 5, d), null, new RectF(0, 0, w, w), q);
        q.setStyle(Paint.Style.STROKE);
        q.setStrokeWidth(2 * d);
        q.setShader(new LinearGradient(0, 0, w, w, 0x66ffffff, 0x4d000000, Shader.TileMode.CLAMP));
        c.drawRoundRect(d, d, w - d, w - d, edge * 1.2f, edge * 1.2f, q);
        q.setShader(new LinearGradient(0, 0, w, w, 0x59000000, 0x40ffffff, Shader.TileMode.CLAMP));
        q.setStrokeWidth(1.5f * d);
        c.drawRect(edge - d * .5f, edge - d * .5f, w - edge + d * .5f, w - edge + d * .5f, q);
        q.setShader(null);
        q.setStyle(Paint.Style.FILL);
    }

    void light(Canvas c, Paint q, int w) {
        q.setShader(Stuff.lamp(w, w, dark ? .07f : .16f, dark ? .28f : .13f));
        c.drawRect(0, 0, w, w, q);
        q.setShader(null);
    }

    // -- places

    boolean flipped() { return !mine(); }

    float cx(int s) { return edge + ((flipped() ? 7 - s % 8 : s % 8) + .5f) * one; }

    float cy(int s) { return top + edge + ((flipped() ? 7 - s / 8 : s / 8) + .5f) * one; }

    int square(float x, float y) {
        int a = (int) Math.floor((x - edge) / one), b = (int) Math.floor((y - top - edge) / one);
        if (a < 0 || b < 0 || a > 7 || b > 7) return NONE;
        return flipped() ? (7 - b) * 8 + 7 - a : b * 8 + a;
    }

    void tint(Canvas c, int s, int color, float a) {
        p.setColor(Stuff.clear(color, a));
        c.drawRect(cx(s) - one / 2, cy(s) - one / 2, cx(s) + one / 2, cy(s) + one / 2, p);
    }

    /** Where a piece could go. */
    void spot(Canvas c, int s, boolean taken) {
        p.setColor(Stuff.clear(dark ? 0xff000000 : 0xff10372c, dark ? .42f : .34f));
        if (!taken) {
            c.drawCircle(cx(s), cy(s), one * .15f, p);
            return;
        }
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(one * .075f);
        c.drawCircle(cx(s), cy(s), one * .43f, p);
        p.setStyle(Paint.Style.FILL);
    }

    // -- moving

    void send(int[] squares) {
        way = squares;
        along = 0;
        float far = 0;
        for (int i = 1; i < way.length; i++) far += (float) Math.hypot(way[i] % 8 - way[i - 1] % 8, way[i] / 8 - way[i - 1] / 8);
        takes = way.length > 2 ? .24f * (way.length - 1) : .17f + .028f * far;
        wake();
    }

    /** Between which two it is, and how far. */
    int leg() { return Math.min(way.length - 2, (int) (along * (way.length - 1))); }

    float part() { return smooth(along * (way.length - 1) - leg()); }

    float wayX() { return mix(cx(way[leg()]), cx(way[leg() + 1]), part()); }

    float wayY() { return mix(cy(way[leg()]), cy(way[leg() + 1]), part()); }

    @Override boolean tick(float dt) {
        boolean more = lift.tick(dt);
        if (way.length > 1) {
            more = true;
            along = Math.min(1, along + dt / takes);
            if (along >= 1) {
                int[] w = way;
                way = new int[0];
                arrived(w);
            }
        }
        return more;
    }

    /** It is there. */
    abstract void arrived(int[] way);

    /** Whether there is something here that we can take in our hand. */
    abstract boolean can(int square);

    /** The finger let go over a square, or touched one. */
    abstract void drop(int square, boolean dragged);

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || way.length > 0) return super.onTouchEvent(m);
        int s = square(m.getX(), m.getY());
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                if (s == NONE) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                gone = 0;
                from = can(s) ? s : NONE;
                if (from != NONE) {
                    picked(s);
                    lift.to = 1;
                    feel(false);
                }
            }
            case MotionEvent.ACTION_MOVE -> gone += Math.abs(m.getX() - fx) + Math.abs(m.getY() - fy);
            case MotionEvent.ACTION_UP -> {
                performClick();
                boolean dragged = from != NONE && gone > 10 * d;
                lift.to = 0;
                if (dragged) lift.set(0);
                if (dragged || from == NONE) drop(s, dragged);
                from = NONE;
            }
            default -> {
                from = NONE;
                lift.to = 0;
            }
        }
        fx = m.getX();
        fy = m.getY();
        wake();
        return true;
    }

    void picked(int square) { }

    /** It is held and follows the finger. */
    boolean held() { return from != NONE && gone > 10 * d; }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    /** A stone with a word beside it: ours on the left below, theirs on the left above. */
    void name(Canvas c, boolean ours, Bitmap stone, String text) {
        float y = ours ? top + getWidth() + top * .55f : top * .45f, s = top * .3f, x = edge + s;
        Stuff.shadow(c, x + s * .08f, y + s * .15f, s * 1.25f, s * 1.25f, .4f);
        p.setColor(-1);
        c.drawBitmap(stone, null, new RectF(x - s, y - s, x + s, y + s), p);
        p.setColor(color(R.color.mid));
        p.setTextSize(15 * d);
        c.drawText(text, x + s * 1.6f, y + 5.2f * d, p);
    }
}
