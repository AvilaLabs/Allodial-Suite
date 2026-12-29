package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;

/** What is drawn on the pages where somebody gets their Allodial Key. It is the same as web/keymark.js, with the same times. */
final class KeyArt {
    private static final int KEY = 0xffe39468;

    private KeyArt() { }

    private static float part(float t, float a, float b) { return Look.clamp((t - a) / (b - a), 0, 1); }

    private static float soft(float x) { return x < .5f ? 4 * x * x * x : 1 - (float) Math.pow(2 - 2 * x, 3) / 2; }

    private static float out(float x) { return 1 - (float) Math.pow(1 - x, 3); }

    private static Paint ink(int color) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);
        return p;
    }

    private static Path around(double[][] f, boolean close) {
        Path p = new Path();
        for (int i = 0; i < f.length; i++) {
            if (i == 0) p.moveTo((float) f[i][0], (float) f[i][1]);
            else p.lineTo((float) f[i][0], (float) f[i][1]);
        }
        if (close) p.close();
        return p;
    }

    /** Something that moves by itself for a while, beginning when it is seen for the first time. */
    private abstract static class Moving extends View {
        private final int time;
        private long began = -1;
        boolean still;

        Moving(Context c, String says, int time) {
            super(c);
            this.time = time;
            still = !Look.moves();
            setContentDescription(says);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        }

        abstract void draw(Canvas c, float ms);

        void at(float ms) { }

        @Override protected final void onDraw(Canvas c) {
            long now = android.view.animation.AnimationUtils.currentAnimationTimeMillis();
            if (began < 0) began = now;
            float ms = still ? time : Math.min(time, now - began);
            draw(c, ms);
            at(ms);
            if (ms < time) postInvalidateOnAnimation();
        }
    }

    /** The key itself. It takes shape out of 128 points that lie anywhere, once, and says when it has settled. */
    static final class Large extends Moving {
        private static final int TIME = 2000, SETTLED = 1560;
        private final Land land;
        private final List<double[]> ends = new ArrayList<>();
        private final int[] r = new int[Land.POINTS * 4];
        private final Paint p;
        private final float size;
        private Runnable settled;

        Large(Context c, String of, float size, boolean still, Runnable settled) {
            super(c, "The drawing of your key, a piece of land between four stones", TIME);
            land = new Land(Land.read(of));
            ends.addAll(List.of(land.corners));
            ends.addAll(land.sown());
            // Other numbers than those of the key, which are nobody's business, not even on the own screen.
            SecureRandom random = new SecureRandom();
            for (int i = 0; i < r.length; i++) r[i] = random.nextInt();
            p = ink(c.getColor(R.color.key));
            this.size = size;
            this.still |= still;
            this.settled = settled;
        }

        private float some(int i, int k) { return (r[i * 4 + k] & 0xffffffffL) / 4294967296f; }

        @Override void at(float ms) {
            if (ms < SETTLED || settled == null) return;
            Runnable s = settled;
            settled = null;
            post(s);
        }

        @Override void draw(Canvas g, float ms) {
            float dp = getResources().getDisplayMetrics().density, w = getWidth(), h = getHeight(), s = size * dp, u = s / 100, ox = (w - s) / 2, oy = (h - s) / 2;
            float press = 1 + .035f * (float) Math.sin(Math.PI * part(ms, 1560, 1860));
            g.save();
            g.scale(press, press, w / 2, h / 2);
            float[][] c = new float[4][];
            for (int i = 0; i < 4; i++) c[i] = new float[] {ox + (float) land.corners[i][0] * u, oy + (float) land.corners[i][1] * u};
            Path ground = new Path();
            ground.moveTo(c[0][0], c[0][1]);
            for (int i = 1; i < 4; i++) ground.lineTo(c[i][0], c[i][1]);
            p.setStyle(Paint.Style.FILL);
            p.setAlpha(Math.round(25.5f * out(part(ms, 1500, 1900))));
            g.drawPath(ground, p);
            p.setAlpha(255);
            p.setStrokeWidth(.016f * s);
            float side = soft(part(ms, 1050, 1520)), cut = soft(part(ms, 1250, 1580));
            for (int i = 0; i < 4 && side > 0; i++) line(g, c[i], c[(i + 1) % 4], side);
            if (cut > 0) line(g, new float[] {ox + (float) land.cut[0][0] * u, oy + (float) land.cut[0][1] * u},
                new float[] {ox + (float) land.cut[1][0] * u, oy + (float) land.cut[1][1] * u}, cut);
            float grown = out(part(ms, 860, 1180));
            for (int i = 0; i < ends.size(); i++) {
                boolean stone = i < 4;
                float late = stone ? 0 : some(i, 2) * 260, t = soft(part(ms, 420 + late, (stone ? 1000 : 1120) + late)), shake = (1 - t) * 1.6f * dp;
                float fx = 6 * dp + some(i, 0) * (w - 12 * dp), fy = 6 * dp + some(i, 1) * (h - 12 * dp);
                float x = fx + (ox + (float) ends.get(i)[0] * u - fx) * t, y = fy + (oy + (float) ends.get(i)[1] * u - fy) * t;
                // Each is a yes or a no until it settles.
                boolean is = ms > 420 || (r[i * 4 + 3] >> (int) (ms / 70) % 32 & 1) == 1;
                p.setAlpha(Math.round(255 * (stone ? 1 : is ? .9f - .2f * t : .22f)));
                float small = 2.1f * dp;
                g.drawCircle(x + (float) Math.sin(ms / 38 + i) * shake, y + (float) Math.cos(ms / 44 + i * 2) * shake,
                    stone ? small + (.044f * s - small) * grown : small - (small - .0125f * s) * t, p);
            }
            g.restore();
        }

        private void line(Canvas g, float[] a, float[] b, float t) { g.drawLine(a[0], a[1], a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, p); }
    }

    /** The small one, on a square of `s` at `x` and `y`. */
    private static void small(Canvas g, Land l, int color, float x, float y, float s) {
        Paint p = ink(color);
        g.save();
        g.translate(x, y);
        g.scale(s / 100, s / 100);
        Path ground = around(l.corners, true);
        p.setAlpha(33);
        g.drawPath(ground, p);
        p.setStyle(Paint.Style.STROKE);
        p.setAlpha(140);
        p.setStrokeWidth(3.6f);
        for (int i = 0; i < 2; i++) for (double[][] r : l.rows(i, 12, 8)) g.drawLine((float) r[0][0], (float) r[0][1], (float) r[1][0], (float) r[1][1], p);
        p.setAlpha(255);
        p.setStrokeWidth(4.5f);
        g.drawPath(ground, p);
        g.drawLine((float) l.cut[0][0], (float) l.cut[0][1], (float) l.cut[1][0], (float) l.cut[1][1], p);
        p.setStyle(Paint.Style.FILL);
        for (double[] c : l.corners) g.drawCircle((float) c[0], (float) c[1], 8.5f, p);
        g.restore();
    }

    /** The key, and the app that it opens. */
    static final class Opened extends Moving {
        private final Land land;
        private final Drawable app;
        private final Paint dots;

        Opened(Context c, String of) {
            super(c, "Your key, and the app that it opens", 850);
            land = new Land(Land.read(of));
            app = Look.icon(c, R.drawable.app_messages, c.getColor(R.color.accent));
            dots = ink(c.getColor(R.color.key));
        }

        @Override void draw(Canvas g, float ms) {
            float dp = getResources().getDisplayMetrics().density, h = getHeight(), key = Math.min(132 * dp, h * .74f), sign = 76 * dp;
            float x = (getWidth() - key - sign - 76 * dp) / 2;
            small(g, land, dots.getColor(), x, (h - key) / 2, key);
            for (float d = 0; d <= 40; d += 40 / 6f) g.drawCircle(x + key + (18 + d) * dp, h / 2, 1.5f * dp, dots);
            // The sign of the app gets its color.
            float t = part(ms, 350, 850), grows = 1 + 2.2f * (float) Math.pow(t - 1, 3) + 1.2f * (float) Math.pow(t - 1, 2), s = sign * (.8f + .2f * grows);
            ColorMatrix gray = new ColorMatrix();
            gray.setSaturation(t);
            Paint p = new Paint();
            p.setColorFilter(new ColorMatrixColorFilter(gray));
            p.setAlpha(Math.round(255 * (.3f + .7f * t)));
            float cx = x + key + 76 * dp + sign / 2;
            int layer = g.saveLayer(cx - s, h / 2 - s, cx + s, h / 2 + s, p);
            app.setBounds(Math.round(cx - s / 2), Math.round(h / 2 - s / 2), Math.round(cx + s / 2), Math.round(h / 2 + s / 2));
            app.draw(g);
            g.restoreToCount(layer);
        }
    }

    /** A sheet of paper on which twelve words are written by hand. */
    static final class Paper extends Moving {
        private static final int[] LONG = {44, 30, 52, 38, 47, 33, 40, 54, 29, 45, 36, 50};
        private final Paint fill, line, key;

        Paper(Context c) {
            super(c, "A sheet of paper with twelve words written by hand", 1600);
            fill = ink(c.getColor(R.color.side));
            line = ink(0);
            line.setStyle(Paint.Style.STROKE);
            key = ink(c.getColor(R.color.key));
            key.setStyle(Paint.Style.STROKE);
            key.setStrokeWidth(2.4f);
        }

        @Override void draw(Canvas g, float ms) {
            float s = getHeight() / 230f;
            Context c = getContext();
            g.translate((getWidth() - 220 * s) / 2, 0);
            g.scale(s, s);
            g.drawRect(14, 10, 206, 220, fill);
            line.setColor(c.getColor(R.color.line));
            line.setStrokeWidth(1.5f);
            g.drawRect(14, 10, 206, 220, line);
            line.setColor(c.getColor(R.color.dim));
            line.setAlpha(128);
            line.setStrokeWidth(3);
            g.drawLine(30, 36, 92, 36, line);
            line.setAlpha(153);
            line.setStrokeWidth(2);
            for (int i = 0; i < 12; i++) {
                float x = i > 5 ? 128 : 44, y = 66 + i % 6 * 24, w = LONG[i], t = part(ms, 300 + i * 90, 600 + i * 90);
                g.drawLine(x - 14, y, x - 10, y, line);
                if (t == 0) continue;
                Path all = new Path(), some = new Path();
                all.moveTo(x, y);
                all.rCubicTo(w * .2f, -7, w * .3f, 6, w * .5f, 0);
                all.rCubicTo(w * .2f, -6, w * .3f, -5, w * .5f, 0);
                var m = new android.graphics.PathMeasure(all, false);
                m.getSegment(0, m.getLength() * t, some, true);
                g.drawPath(some, key);
            }
        }
    }

    /**
     * One key and the twelve apps are the first plots with light on a map that goes on past every edge. The apps get their light one after the other, then the
     * view draws back once, and it rests.
     */
    static final class Map extends Moving {
        private static final int[] APPS = {R.drawable.app_drive, R.drawable.app_docs, R.drawable.app_sheets, R.drawable.app_slides, R.drawable.app_forms,
            R.drawable.app_notes, R.drawable.app_contacts, R.drawable.app_calendar, R.drawable.app_mail, R.drawable.app_photos, R.drawable.app_pdf, R.drawable.app_messages};
        private static final int[] COLORS = {0xff63c2a8, 0xff86b3f2, 0xff83cc7f, 0xffb4c1d1, 0xffbfa1f0, 0xffe6cf57, 0xff6fc3dd, 0xfff594a9, 0xff9fb0fa, 0xffe79be0,
            0xfff79a8f, 0xff5fd0ab};
        private static final int[][] FAR = {{7, -2}, {-7, 4}};
        private static final int X0 = -16, X1 = 19, Y0 = -17, Y1 = 21, LIT = 500, WIDE = 1500;
        private final float near, away;
        private final float[] lines, dots;
        private final Path shade = new Path();
        private final Path[] far = new Path[2], plots = new Path[12];
        private final float[][] mids = new float[12][2];
        private final Drawable[] signs = new Drawable[12];
        private final Drawable key;
        private final Path mine;
        private final Paint p = ink(0), light = new Paint(), fade = new Paint();

        Map(Context c, float near, float away) {
            super(c, "A map of plots of land. One key and twelve apps have light, and the many others around them are still dark.", WIDE + 3200);
            this.near = near;
            this.away = away;
            List<double[]> ends = new ArrayList<>(), at = new ArrayList<>();
            for (int i = X0; i < X1; i++) for (int j = Y0; j < Y1; j++) {
                double[] s = stone(i, j);
                if (!open(i, j, i, j - 1, 2)) {
                    ends.add(s);
                    ends.add(stone(i + 1, j));
                }
                if (!open(i, j, i - 1, j, 3)) {
                    ends.add(s);
                    ends.add(stone(i, j + 1));
                }
                if (!(i > -3 && i < 0 && j > 0 && j < 3)) at.add(s);
                if (!ofKey(i, j) && !ofApps(i, j) && some(i, j, 4) < .3) shade.addPath(around(plot(i, j), true));
            }
            lines = flat(ends);
            dots = flat(at);
            for (int k = 0; k < 2; k++) far[k] = around(plot(FAR[k][0], FAR[k][1]), true);
            for (int k = 0; k < 12; k++) {
                double[][] f = plot(k % 4, k / 4);
                plots[k] = around(f, true);
                for (double[] s : f) for (int n = 0; n < 2; n++) mids[k][n] += (float) s[n] / 4;
                signs[k] = Look.icon(c, APPS[k], COLORS[k]);
            }
            mine = around(new double[][] {stone(-3, 0), stone(0, 0), stone(0, 3), stone(-3, 3)}, true);
            key = Look.icon(c, R.drawable.key, KEY);
            light.setShader(new RadialGradient(0, 0, 1, KEY & 0x26ffffff, KEY & 0xffffff, Shader.TileMode.CLAMP));
            fade.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
            setLayerType(LAYER_TYPE_HARDWARE, null);
        }

        private static float[] flat(List<double[]> l) {
            float[] f = new float[l.size() * 2];
            for (int i = 0; i < l.size(); i++) {
                f[2 * i] = (float) l.get(i)[0];
                f[2 * i + 1] = (float) l.get(i)[1];
            }
            return f;
        }

        /** Always the same number for the same place, as in web/keymark.js. */
        private static double some(int i, int j, int k) {
            int v = (i + 64) * 374761393 ^ (j + 64) * 668265263 ^ (k + 1) * 1274126177;
            v = (v ^ v >>> 13) * 1274126177;
            return ((v ^ v >>> 16) & 0xffffffffL) / 4294967296.;
        }

        private static double[] loose(int i, int j) { return new double[] {i * 10 + (some(i, j, 0) - .5) * 2.8, j * 10 + (some(i, j, 1) - .5) * 2.8}; }

        /** The sides of the plot of the key are straight, as in its drawing, so what lies along them is on the line. */
        private static double[] stone(int i, int j) {
            if (i < -3 || i > 0 || j < 0 || j > 3) return loose(i, j);
            if (j == 0 || j == 3) return Land.mix(loose(-3, j), loose(0, j), (i + 3) / 3.);
            return i == -3 || i == 0 ? Land.mix(loose(i, 0), loose(i, 3), j / 3.) : loose(i, j);
        }

        private static double[][] plot(int i, int j) { return new double[][] {stone(i, j), stone(i + 1, j), stone(i + 1, j + 1), stone(i, j + 1)}; }

        private static boolean ofKey(int i, int j) { return i >= -3 && i < 0 && j >= 0 && j < 3; }

        private static boolean ofApps(int i, int j) { return i >= 0 && i < 4 && j >= 0 && j < 3; }

        /** Two plots without a border between them are one larger one, which only happens where it is dark. */
        private static boolean open(int i, int j, int a, int b, int k) {
            return ofKey(i, j) && ofKey(a, b) || !ofKey(i, j) && !ofApps(i, j) && !ofKey(a, b) && !ofApps(a, b) && some(i, j, k) < .2;
        }

        @Override protected void onSizeChanged(int w, int h, int ow, int oh) {
            fade.setShader(new LinearGradient(0, 0, 0, h, new int[] {0, 0xff000000, 0xff000000, 0}, new float[] {0, .3f, .8f, 1}, Shader.TileMode.CLAMP));
        }

        @Override void draw(Canvas g, float ms) {
            float w = getWidth(), h = getHeight(), dp = getResources().getDisplayMetrics().density;
            float back = still ? 1 : soft(part(ms, WIDE, WIDE + 1700)), s = Math.max(w, h) / 200 * (near + (away - near) * back), px = dp / s;
            g.save();
            g.translate(w / 2, h / 2);
            g.scale(s, s);
            g.translate(-5, -15);
            g.save();
            g.translate(0, 15);
            g.scale(74, 56);
            g.drawCircle(0, 0, 1, light);
            g.restore();
            fill(g, shade, 0xffffff, .018f);
            p.setStyle(Paint.Style.STROKE);
            p.setColor(0xff4d4039);
            p.setStrokeWidth(px);
            g.drawLines(lines, p);
            p.setColor(0xff6d5a4e);
            p.setStrokeWidth(.68f);
            g.drawPoints(dots, p);
            for (int k = 0; k < 2 && !still; k++) fill(g, far[k], KEY, flicker(part(ms, WIDE + 1800 + k * 260, WIDE + 2900 + k * 260)));
            for (int k = 0; k < 12; k++) {
                int late = k % 4 * 110 + Math.abs(k / 4 - 1) * 70;
                float t = still ? 1 : out(part(ms, LIT + late, LIT + late + 400));
                int gray = Math.round(android.graphics.Color.luminance(COLORS[k]) * 120 + 110);
                int color = Look.mix(android.graphics.Color.rgb(gray, gray, gray), COLORS[k], t);
                float a = .3f + .7f * t;
                fill(g, plots[k], color, .13f * a);
                p.setStyle(Paint.Style.STROKE);
                p.setColor(color);
                p.setAlpha(Math.round(255 * a));
                p.setStrokeWidth(1.2f * px);
                g.drawPath(plots[k], p);
                sign(g, signs[k], color, a, mids[k][0] - 3.15f, mids[k][1] - 3.15f, 6.3f);
            }
            fill(g, mine, KEY, .13f);
            p.setStyle(Paint.Style.STROKE);
            p.setColor(KEY);
            p.setStrokeWidth(1.6f * px);
            g.drawPath(mine, p);
            p.setStyle(Paint.Style.FILL);
            for (int i = 0; i < 4; i++) {
                double[] c = stone(i == 1 || i == 2 ? 0 : -3, i < 2 ? 0 : 3);
                g.drawCircle((float) c[0], (float) c[1], .95f, p);
            }
            sign(g, key, KEY, 1, -24.6f, 5.4f, 19.2f);
            g.restore();
            g.drawRect(0, 0, w, h, fade);
        }

        private void fill(Canvas g, Path of, int color, float alpha) {
            p.setStyle(Paint.Style.FILL);
            p.setColor(color);
            p.setAlpha(Math.round(255 * alpha));
            g.drawPath(of, p);
        }

        /** A drawing has whole numbers for its edges, so it is made a hundred times as large first. */
        private static void sign(Canvas g, Drawable d, int color, float alpha, float x, float y, float s) {
            g.save();
            g.translate(x, y);
            g.scale(s / 280, s / 280);
            d.setBounds(0, 0, 280, 280);
            d.setTint(color);
            d.setAlpha(Math.round(255 * alpha));
            d.draw(g);
            g.restore();
        }

        private static float flicker(float t) {
            float[] at = {0, .12f, .2f, .34f, .46f, .58f, 1}, is = {0, .2f, .04f, .15f, 0, .1f, 0};
            for (int i = 1; i < at.length; i++) if (t <= at[i]) return is[i - 1] + (is[i] - is[i - 1]) * (t - at[i - 1]) / (at[i] - at[i - 1]);
            return 0;
        }
    }

    /** The 12 words, three at each corner of the land that the key has in its drawing. */
    static final class Words extends ViewGroup {
        private final float[][] at = new float[4][];
        private final Paint p;
        private final Path ground = new Path();
        private long began = -1;

        Words(Context c, String of, String[] words) {
            super(c);
            setWillNotDraw(false);
            setLayoutDirection(LAYOUT_DIRECTION_LTR);
            p = ink(c.getColor(R.color.key));
            double[][] is = new Land(Land.read(of)).corners;
            double[][] from = {{17, 19}, {83, 17}, {84, 83}, {16, 82}}, to = {{22, 22}, {376, 20}, {380, 270}, {22, 272}};
            for (int i = 0; i < 4; i++) {
                at[i] = new float[] {(float) (to[i][0] + (is[i][0] - from[i][0]) * 1.5), (float) (to[i][1] + (is[i][1] - from[i][1]) * 1.5)};
                if (i == 0) ground.moveTo(at[i][0], at[i][1]);
                else ground.lineTo(at[i][0], at[i][1]);
            }
            ground.close();
            for (int i = 0; i < words.length; i++) {
                var row = Look.row(c);
                TextView n = Look.text(c, "" + (i + 1), 14, R.color.dim), w = Look.text(c, words[i], 18, R.color.ink);
                n.setMinWidth(Look.dp(c, 28));
                w.setSingleLine();
                row.addView(n);
                row.addView(w);
                row.setContentDescription("Word " + (i + 1) + ", " + words[i]);
                addView(row);
            }
        }

        @Override protected void onMeasure(int width, int height) {
            int w = Math.min(MeasureSpec.getSize(width), Look.dp(getContext(), 400)), h = w * 29 / 40;
            for (int i = 0; i < getChildCount(); i++) getChildAt(i).measure(MeasureSpec.makeMeasureSpec(w * 79 / 200, MeasureSpec.AT_MOST), MeasureSpec.UNSPECIFIED);
            // With large letters the land grows, so that no word lies on another.
            int need = 0;
            for (int i = 0; i < getChildCount(); i++) need = Math.max(need, getChildAt(i).getMeasuredHeight());
            setMeasuredDimension(MeasureSpec.getSize(width), Math.max(h, Math.round(need * 6 / .69f)));
        }

        /** They are read aloud from 1 to 12, and not as they lie on the sheet. */
        @Override public void addChildrenForAccessibility(java.util.ArrayList<View> out) { for (int i = 0; i < getChildCount(); i++) out.add(getChildAt(i)); }

        private float left() { return (getWidth() - wide()) / 2; }

        private float wide() { return Math.min(getWidth(), Look.dp(getContext(), 400)); }

        @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
            float w = wide(), h = b - t, top = h * .14f, all = h * .75f, one = all * .92f / 6;
            for (int i = 0; i < getChildCount(); i++) {
                View v = getChildAt(i);
                int row = i % 3 + i / 6 * 3;
                float x = left() + w * (.13f + (i / 3 % 2) * .395f), y = top + row * one + (row > 2 ? all * .08f : 0) + (one - v.getMeasuredHeight()) / 2;
                v.layout(Math.round(x), Math.round(y), Math.round(x) + v.getMeasuredWidth(), Math.round(y) + v.getMeasuredHeight());
            }
        }

        @Override protected void onDraw(Canvas g) {
            long now = android.view.animation.AnimationUtils.currentAnimationTimeMillis();
            if (began < 0) began = Look.moves() ? now : now - 2000;
            float ms = now - began, side = out(part(ms, 100, 600));
            g.save();
            g.translate(left(), 0);
            g.scale(wide() / 400, getHeight() / 290f);
            p.setStyle(Paint.Style.FILL);
            p.setAlpha(Math.round(31 * part(ms, 500, 1200)));
            g.drawPath(ground, p);
            p.setAlpha(255);
            p.setStrokeWidth(2.4f);
            for (int i = 0; i < 4 && side > 0; i++) {
                float[] a = at[i], b = at[(i + 1) % 4];
                g.drawLine(a[0], a[1], a[0] + (b[0] - a[0]) * side, a[1] + (b[1] - a[1]) * side, p);
            }
            for (float[] a : at) g.drawCircle(a[0], a[1], 8 * out(part(ms, 0, 400)), p);
            g.restore();
            if (ms < 1200) postInvalidateOnAnimation();
        }
    }
}
