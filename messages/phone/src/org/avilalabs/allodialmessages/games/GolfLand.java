package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import java.util.List;

/** What lies still on a hole of mini golf. It is taken from the view and then drawn beside the screen, because that takes a while. */
final class GolfLand {
    private static final float WIDE = GolfView.WIDE, HIGH = GolfView.HIGH, CUP = GolfView.CUP, FRAME = 40;
    private final boolean dark, lies;
    private final float u, ox, oy;
    private final RectF box;
    private final float[] edge, tee, cup;
    private final List<float[]> blocks, sand, water, slopes, domes, pipe;
    private final Bitmap grass, rough, beach, deep, wood;
    private final Path path = new Path();

    GolfLand(GolfView v) {
        dark = v.dark;
        lies = v.lies;
        u = v.u;
        ox = v.ox;
        oy = v.oy;
        box = new RectF(v.box);
        edge = v.edge;
        tee = v.tee;
        cup = v.cup;
        blocks = v.blocks;
        sand = v.sand;
        water = v.water;
        slopes = v.slopes;
        domes = v.domes;
        pipe = v.pipe;
        grass = v.grass;
        rough = v.rough;
        beach = v.beach;
        deep = v.deep;
        wood = v.wood;
    }

    /** From here on a canvas is in millimetres. */
    private void field(Canvas c) {
        c.translate(lies ? ox + HIGH * u : ox, oy);
        if (lies) c.rotate(90);
        c.scale(u, u);
    }

    /** A shift on the screen, in the millimetres of the field. */
    private float dx(float x, float y) { return lies ? y : x; }

    private float dy(float x, float y) { return lies ? -x : y; }

    private static Path shape(float[] a, int from) {
        Path o = new Path();
        for (int i = from; i + 1 < a.length; i += 2)
            if (i == from) o.moveTo(a[i], a[i + 1]);
            else o.lineTo(a[i], a[i + 1]);
        o.close();
        return o;
    }

    /** Covers everything with a picture. As a single shader, because pictures laid side by side show their edges when they are small. */
    private void tiles(Canvas c, Bitmap b, float size, Paint p) {
        Shader.TileMode how = b == wood ? Shader.TileMode.MIRROR : Shader.TileMode.REPEAT;
        BitmapShader all = new BitmapShader(b, how, how);
        Matrix m = new Matrix();
        m.setScale(size / b.getWidth(), size / b.getHeight());
        m.postTranslate(-1200, -400);
        all.setLocalMatrix(m);
        p.setShader(all);
        c.drawRect(-1200, -400, WIDE + 1200, HIGH + 400, p);
        p.setShader(null);
    }

    /** Everything that lies still, as large as the box. */
    Bitmap draw() {
        Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(box.width())), Math.max(1, Math.round(box.height())), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        c.translate(-box.left, -box.top);
        field(c);
        p.setColor(-1);
        tiles(c, rough, 330, p);
        Path floor = shape(edge, 0);
        // The frame stands on the lawn and throws a shadow there.
        p.setStrokeJoin(Paint.Join.ROUND);
        solid(c, p, floor, true);
        c.save();
        c.clipPath(floor);
        p.setColor(-1);
        tiles(c, grass, 300, p);
        // Mown in stripes.
        p.setColor(dark ? 0x10ffffff : 0x17ffffff);
        for (int i = -4; i < 16; i += 2) c.drawRect(-200, i * 120, WIDE + 200, i * 120 + 120, p);
        for (float[] s : slopes) slope(c, p, s);
        for (float[] s : domes) dome(c, p, s);
        for (float[] s : sand) hollow(c, p, s, beach, 260, dark ? .5f : .34f);
        for (float[] s : water) hollow(c, p, s, deep, 330, dark ? .65f : .5f);
        // The mat of the tee.
        p.setShader(null);
        p.setColor(dark ? 0x3cffffff : 0x40104030);
        c.drawRoundRect(tee[0] - 62, tee[1] - 62, tee[0] + 62, tee[1] + 62, 26, 26, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(4);
        p.setColor(0x66ffffff);
        c.drawRoundRect(tee[0] - 54, tee[1] - 54, tee[0] + 54, tee[1] + 54, 20, 20, p);
        p.setStyle(Paint.Style.FILL);
        if (pipe.size() == 3) mouths(c, p);
        // What the frame and the blocks throw onto the grass.
        p.setMaskFilter(new BlurMaskFilter(16, BlurMaskFilter.Blur.NORMAL));
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(26);
        p.setColor(dark ? 0xb0000000 : 0x78000000);
        c.save();
        c.translate(dx(9, 13), dy(9, 13));
        c.drawPath(floor, p);
        c.restore();
        p.setStyle(Paint.Style.FILL);
        for (float[] s : blocks) {
            c.save();
            c.translate(dx(16, 22), dy(16, 22));
            c.drawPath(shape(s, 0), p);
            c.restore();
        }
        p.setMaskFilter(null);
        for (float[] s : blocks) solid(c, p, shape(s, 0), false);
        c.restore();
        // The cup.
        p.setColor(-1);
        p.setShader(new LinearGradient(cup[0] + dx(-CUP, -CUP), cup[1] + dy(-CUP, -CUP), cup[0] + dx(CUP, CUP), cup[1] + dy(CUP, CUP), 0xff0a1512, 0xff3a5a4c, Shader.TileMode.CLAMP));
        c.drawCircle(cup[0], cup[1], CUP, p);
        p.setShader(null);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(5);
        p.setColor(dark ? 0xffcfd8d0 : 0xfff7f7ee);
        c.drawCircle(cup[0], cup[1], CUP, p);
        p.setStyle(Paint.Style.FILL);
        // Light from the upper left over everything.
        p.setColor(-1);
        p.setShader(new RadialGradient(300, 300, 1900, new int[] {dark ? 0x14fff4d0 : 0x26fffbe8, 0, dark ? 0x59000000 : 0x26000000}, new float[] {0, .45f, 1}, Shader.TileMode.CLAMP));
        c.drawRect(-1300, -500, WIDE + 1300, HIGH + 500, p);
        return b;
    }

    /** Wood that stands up: the frame around the field, or a block in it. */
    private void solid(Canvas c, Paint p, Path o, boolean frame) {
        p.setShader(null);
        int light = dark ? 0xff9a744f : 0xffecc795, low = dark ? 0xff3b281a : 0xff83593a;
        if (frame) {
            p.setStyle(Paint.Style.STROKE);
            p.setMaskFilter(new BlurMaskFilter(20, BlurMaskFilter.Blur.NORMAL));
            p.setStrokeWidth(2 * FRAME);
            p.setColor(dark ? 0xc0000000 : 0x80000000);
            c.save();
            c.translate(dx(12, 18), dy(12, 18));
            c.drawPath(o, p);
            c.restore();
            p.setMaskFilter(null);
            for (int i = 0; i < 3; i++) {
                p.setStrokeWidth(2 * FRAME - (i == 2 ? 12 : i == 1 ? 5 : 0));
                p.setColor(i == 0 ? low : i == 1 ? light : dark ? 0xff75543a : 0xffc79a66);
                c.save();
                // The light edge is on the side where the light comes from.
                if (i == 1) c.translate(dx(-1.5f, -2), dy(-1.5f, -2));
                if (i == 2) c.translate(dx(1, 1.5f), dy(1, 1.5f));
                c.drawPath(o, p);
                c.restore();
            }
            // Its grain follows it.
            for (int i = 0; i < 5; i++) {
                p.setStrokeWidth(2 * (8 + i * 6.5f));
                p.setColor(Stuff.clear(i % 2 == 0 ? low : light, .09f));
                c.drawPath(o, p);
            }
            p.setStyle(Paint.Style.FILL);
            return;
        }
        p.setColor(low);
        c.drawPath(o, p);
        c.save();
        c.clipPath(o);
        p.setColor(-1);
        tiles(c, wood, 420, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(10);
        p.setColor(light);
        c.save();
        c.translate(dx(2.5f, 3.5f), dy(2.5f, 3.5f));
        c.drawPath(o, p);
        c.restore();
        p.setColor(low);
        c.save();
        c.translate(dx(-3, -4), dy(-3, -4));
        p.setStrokeWidth(7);
        c.drawPath(o, p);
        c.restore();
        p.setStyle(Paint.Style.FILL);
        c.restore();
    }

    /** Sand or water, a little lower than the grass. */
    private void hollow(Canvas c, Paint p, float[] s, Bitmap of, float size, float dim) {
        Path o = shape(s, 0);
        p.setShader(null);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(16);
        p.setColor(dark ? 0xff235b45 : 0xff4c9159);
        c.drawPath(o, p);
        p.setStyle(Paint.Style.FILL);
        c.save();
        c.clipPath(o);
        p.setColor(-1);
        tiles(c, of, size, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(30);
        p.setMaskFilter(new BlurMaskFilter(13, BlurMaskFilter.Blur.NORMAL));
        p.setColor(Stuff.clear(0, dim));
        c.save();
        c.translate(dx(5, 7), dy(5, 7));
        c.drawPath(o, p);
        c.restore();
        p.setMaskFilter(null);
        p.setStyle(Paint.Style.FILL);
        c.restore();
    }

    /** Darker where it goes down, with marks that point there. */
    private void slope(Canvas c, Paint p, float[] s) {
        Path o = shape(s, 2);
        RectF b = new RectF();
        o.computeBounds(b, true);
        float l = (float) Math.hypot(s[0], s[1]), nx = s[0] / l, ny = s[1] / l;
        float reach = Math.abs(nx) * b.width() / 2 + Math.abs(ny) * b.height() / 2;
        p.setColor(-1);
        p.setShader(new LinearGradient(b.centerX() - nx * reach, b.centerY() - ny * reach, b.centerX() + nx * reach, b.centerY() + ny * reach, new int[] {dark ? 0x30ffffff : 0x59ffffff, 0x00ffffff, dark ? 0x66000000 : 0x42000000}, new float[] {0, .45f, 1}, Shader.TileMode.CLAMP));
        c.drawPath(o, p);
        p.setShader(null);
        c.save();
        c.clipPath(o);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeWidth(9);
        p.setColor(dark ? 0x4dffffff : 0x80ffffff);
        for (float a = -reach + 70; a < reach; a += 105)
            for (float t = -480; t <= 480; t += 160) {
                float x = b.centerX() + nx * a - ny * t, y = b.centerY() + ny * a + nx * t, w = 24;
                path.rewind();
                path.moveTo(x - ny * w - nx * w * .8f, y + nx * w - ny * w * .8f);
                path.lineTo(x, y);
                path.lineTo(x + ny * w - nx * w * .8f, y - nx * w - ny * w * .8f);
                c.drawPath(path, p);
            }
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setStyle(Paint.Style.FILL);
        c.restore();
    }

    /** A hill or a bowl. A hill is light on the side of the lamp, and a bowl on the other. */
    private void dome(Canvas c, Paint p, float[] s) {
        float side = s[3] < 0 ? 1 : -1, n = s[2];
        float hx = s[0] + dx(-side * n * .42f, -side * n * .52f), hy = s[1] + dy(-side * n * .42f, -side * n * .52f), lx = s[0] + dx(side * n * .42f, side * n * .52f), ly = s[1] + dy(side * n * .42f, side * n * .52f);
        c.save();
        path.rewind();
        path.addCircle(s[0], s[1], n, Path.Direction.CW);
        c.clipPath(path);
        float strong = Math.min(1, Math.abs(s[3]) / 1300 + .25f);
        p.setColor(-1);
        p.setShader(new RadialGradient(lx, ly, n * 1.05f, Stuff.clear(0, (dark ? .55f : .40f) * strong), 0, Shader.TileMode.CLAMP));
        c.drawCircle(s[0], s[1], n, p);
        p.setColor(-1);
        p.setShader(new RadialGradient(hx, hy, n * .95f, Stuff.clear(-1, (dark ? .24f : .50f) * strong), 0x00ffffff, Shader.TileMode.CLAMP));
        c.drawCircle(s[0], s[1], n, p);
        p.setShader(null);
        c.restore();
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(3);
        for (int i = 1; i < 4; i++) {
            p.setColor(Stuff.clear(-1, (dark ? .10f : .20f) * strong));
            c.drawCircle(s[0], s[1], n * i / 4 + n * .1f, p);
        }
        p.setStyle(Paint.Style.FILL);
    }

    private void mouths(Canvas c, Paint p) {
        for (int i = 0; i < 2; i++) {
            float[] a = pipe.get(i), w = pipe.get(2);
            p.setColor(dark ? 0xff2e4d43 : 0xff2b5c4c);
            if (i == 1) {
                // It leads out like a gutter.
                c.save();
                c.translate(a[0], a[1]);
                c.rotate((float) Math.toDegrees(Math.atan2(w[1], w[0])));
                p.setColor(-1);
                p.setShader(new LinearGradient(0, 0, 130, 0, dark ? 0xff101b17 : 0xff1c3a30, 0x00204035, Shader.TileMode.CLAMP));
                c.drawRoundRect(-6, -40, 130, 40, 30, 30, p);
                p.setShader(null);
                c.restore();
            }
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(20);
            p.setColor(dark ? 0xff7d8a83 : 0xff8f9d95);
            c.drawCircle(a[0], a[1], 52, p);
            p.setStrokeWidth(6);
            p.setColor(dark ? 0xffaebab3 : 0xffd9e2dc);
            c.drawCircle(a[0] + dx(-2, -3), a[1] + dy(-2, -3), 54, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(-1);
            p.setShader(new RadialGradient(a[0] + dx(8, 12), a[1] + dy(8, 12), 60, 0xff20302b, 0xff060a09, Shader.TileMode.CLAMP));
            c.drawCircle(a[0], a[1], 43, p);
            p.setShader(null);
        }
    }
}
