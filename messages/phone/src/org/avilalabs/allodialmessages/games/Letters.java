package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;

/** Small tiles with letters on them, as they lie on felt. */
final class Letters {
    /** As it lies there, touched, a word, a word that was found before, and face down. */
    static final int PLAIN = 0, SOFT = 1, GOOD = 2, OLD = 3, BACK = 4;
    static final int SINGLE = 0, ACROSS = 1, DOWN = 2;
    /** How much of its size a tile is thick. */
    private static final float THICK = .065f;

    private final boolean dark;
    private final int size;
    private final Bitmap[][] looks = new Bitmap[5][3];
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG), ink;
    private final RectF box = new RectF();

    /** `kinds` is how many of the three shapes are needed. */
    Letters(MainActivity on, boolean dark, int size, int kinds, float d) {
        this.dark = dark;
        this.size = size;
        for (int i = 0; i < 5; i++)
            for (int k = 0; k < (i == BACK ? 1 : kinds); k++) {
                int look = i, kind = k;
                looks[i][k] = Stuff.kept("letter" + size + "," + i + "," + k + dark, () -> make(look, kind));
            }
        ink = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        ink.setTypeface(on.getResources().getFont(R.font.inter));
        ink.setFontVariationSettings("'wght' 600");
        ink.setTextAlign(Paint.Align.CENTER);
    }

    static int color(int look, boolean dark) {
        return switch (look) {
            case SOFT -> dark ? 0xffa9cdbf : 0xffcbe6db;
            case GOOD -> dark ? 0xff3a9f83 : 0xff1d7a64;
            case OLD -> dark ? 0xffcfb365 : 0xffe9cf85;
            case BACK -> dark ? 0xff2c6f5e : 0xff1b6d5a;
            default -> dark ? 0xffddd8cb : 0xfffffbf2;
        };
    }

    private Bitmap make(int look, int kind) {
        int w = kind == ACROSS ? size * 2 : size, h = Math.round((kind == DOWN ? 2 : 1) * size * (1 + THICK / 2) + 2);
        int[] px = new int[w * h];
        float s = size / 100f, a = kind == ACROSS ? 200 : 100, b = kind == DOWN ? 200 : 100, t = THICK * 100;
        Path under = new Path(), top = new Path();
        under.addRoundRect(2.5f, 2.5f + t, a - 2.5f, b - 2.5f + t / 2, 17, 17, Path.Direction.CW);
        top.addRoundRect(2.5f, 2.5f, a - 2.5f, b - 2.5f - t / 2, 17, 17, Path.Direction.CW);
        int c = color(look, dark);
        Stuff.carved(px, w, h, under, s, Stuff.shade(c, -.34f), .1f, 4);
        Stuff.carved(px, w, h, top, s, c, look == GOOD || look == BACK ? .45f : .3f, 6.5f);
        Bitmap m = Stuff.of(px, w, h);
        m.setHasMipMap(true);
        return m;
    }

    /** A letter of its own. `up` is how far it is lifted, and `turn` goes from 0 for face down to 1. */
    void single(Canvas c, char letter, float x, float y, float s, int look, float up, float turn) {
        float wide = Math.max(.02f, Math.abs(1 - 2 * turn));
        boolean back = turn < .5f;
        shape(c, SINGLE, x, y, s, back ? BACK : look, up, wide);
        if (back) {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(s * .035f);
            p.setColor(Stuff.clear(-1, .32f));
            float r = s * .17f;
            box.set(x - r * wide, y - r - lift(s, up), x + r * wide, y + r - lift(s, up));
            c.drawOval(box, p);
            p.setStyle(Paint.Style.FILL);
        } else letter(c, letter, x, y, s, look, up, wide);
    }

    private static float lift(float s, float up) { return s * (.12f * up + THICK * .25f); }

    /** Only the tile. `x` and `y` are the middle of its first letter. */
    void shape(Canvas c, int kind, float x, float y, float s, int look, float up, float wide) {
        float w = kind == ACROSS ? 2 * s : s, h = kind == DOWN ? 2 * s : s, cx = x + (w - s) / 2, cy = y + (h - s) / 2;
        Stuff.shadow(c, cx + s * (.03f + .10f * up), cy + s * (.09f + .20f * up), w * (.55f + .05f * up) * wide, h * .56f, .62f - .14f * up);
        Bitmap b = looks[look][kind];
        float grow = 1 + .05f * up, bw = w / 2 * grow * wide, k = grow * s / size;
        box.set(cx - bw, cy - h / 2 * grow - s * .12f * up, cx + bw, cy - h / 2 * grow - s * .12f * up + b.getHeight() * k);
        p.setColor(-1);
        c.drawBitmap(b, null, box, p);
    }

    void letter(Canvas c, char letter, float x, float y, float s, int look, float up, float wide) {
        boolean light = look == GOOD;
        ink.setTextSize(s * .56f * (1 + .05f * up));
        float by = y + s * .56f * .364f - lift(s, up);
        c.save();
        c.scale(wide, 1, x, y);
        String l = String.valueOf(Character.toUpperCase(letter));
        ink.setColor(light ? 0x40000000 : 0x8cffffff);
        c.drawText(l, x, by + s * .014f, ink);
        ink.setColor(light ? 0xffffffff : 0xff1c2a25);
        c.drawText(l, x, by, ink);
        c.restore();
    }

    /** Green felt, a little lower than what is around it. */
    static Bitmap felt(int s, boolean dark, float round, float d) {
        return Stuff.kept("felt" + s + dark + round, () -> {
            Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(b);
            Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            Path r = new Path();
            r.addRoundRect(0, 0, s, s, round, round, Path.Direction.CW);
            c.clipPath(r);
            c.drawBitmap(Stuff.cloth(s, s, dark ? 0xff1c4a3f : 0xff4a917d, .05f), null, new RectF(0, 0, s, s), q);
            q.setShader(Stuff.lamp(s, s, dark ? .07f : .17f, dark ? .30f : .14f));
            c.drawRect(0, 0, s, s, q);
            q.setShader(null);
            if (round > 0) {
                q.setStyle(Paint.Style.STROKE);
                q.setStrokeWidth(7 * d);
                q.setColor(dark ? 0x8c000000 : 0x59062a20);
                q.setMaskFilter(new BlurMaskFilter(5 * d, BlurMaskFilter.Blur.NORMAL));
                c.drawRoundRect(-3 * d, -2 * d, s + 3 * d, s + 4 * d, round, round, q);
                q.setMaskFilter(null);
            }
            return b;
        });
    }

    /** A shallow place for one letter. */
    static void well(Canvas c, Paint p, float x, float y, float s, float round, boolean dark) {
        p.setColor(Stuff.clear(-1, dark ? .07f : .20f));
        c.drawRoundRect(x - s / 2, y - s / 2 + s * .025f, x + s / 2, y + s / 2 + s * .025f, round, round, p);
        p.setColor(dark ? 0xff14382f : 0xff3b7a68);
        c.drawRoundRect(x - s / 2, y - s / 2, x + s / 2, y + s / 2, round, round, p);
        p.setColor(dark ? 0xff183f35 : 0xff438572);
        c.drawRoundRect(x - s / 2, y - s / 2 + s * .035f, x + s / 2, y + s / 2, round, round, p);
    }
}
