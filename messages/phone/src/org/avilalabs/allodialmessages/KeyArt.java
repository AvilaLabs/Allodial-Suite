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
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;

/** What is drawn on the pages where somebody gets their Allodial Key. It is the same as web/keymark.js and web/keyart.js, with the same times. */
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

        @Override protected final void onDraw(Canvas c) {
            long now = android.view.animation.AnimationUtils.currentAnimationTimeMillis();
            if (began < 0) began = now;
            float ms = still ? time : Math.min(time, now - began);
            draw(c, ms);
            if (ms < time) postInvalidateOnAnimation();
        }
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
            super(c, "Your key and the app it opens", 850);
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
                float x = i > 5 ? 128 : 44, y = 62 + i % 6 * 23 + (i % 6 > 2 ? 9 : 0), w = LONG[i], t = part(ms, 300 + i * 90, 600 + i * 90);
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

    // -- points, which are what a key is made of

    /** Numbers between 0 and 1 that aren't those of the key, which are nobody's business, not even on the own screen. */
    private static float[] random(int n) {
        SecureRandom r = new SecureRandom();
        float[] f = new float[n];
        for (int i = 0; i < n; i++) f[i] = r.nextFloat();
        return f;
    }

    /** Always the same number for the same place, as in web/keyart.js. */
    private static double some(int i, int j, int k) {
        int v = (i + 64) * 374761393 ^ (j + 64) * 668265263 ^ (k + 1) * 1274126177;
        v = (v ^ v >>> 13) * 1274126177;
        return ((v ^ v >>> 16) & 0xffffffffL) / 4294967296.;
    }

    private static Typeface face(Context c, int weight) { return Look.weight(Look.text(c, "", 14, R.color.ink), weight).getPaint().getTypeface(); }

    /** A drawing has whole numbers for its edges, so it is made a hundred times as large first. */
    private static void sign(Canvas g, Drawable d, float alpha, float x, float y, float s) {
        g.save();
        g.translate(x, y);
        g.scale(s / 280, s / 280);
        d.setBounds(0, 0, 280, 280);
        d.setAlpha(Math.round(255 * alpha));
        d.draw(g);
        g.restore();
    }

    /** The login that everybody knows. It falls apart, and one button is left in its place. */
    static final class Login extends Moving {
        private static final int BREAKS = 1700, POINTS = 128;
        private static final float[] FIELDS = {56.5f, 107.5f, 186.5f};
        private final float[] r = random(3 * POINTS);
        private final float[][] from = new float[POINTS][], to = new float[POINTS][];
        private final Paint p = ink(0);
        private final Drawable key;
        private final Typeface plain, strong;

        Login(Context c) {
            super(c, "A login with an email and a password falls apart. One button is left, Continue with your Allodial Key.", BREAKS + 1900);
            key = Look.icon(c, R.drawable.key, 0xff1a110c);
            plain = face(c, 400);
            strong = face(c, 520);
            for (int i = 0; i < POINTS; i++) {
                from[i] = around(FIELDS[Math.min(2, i / 42)], 42, i < 126 ? i % 42 : 20 * (i - 126), 42);
                to[i] = around(94, 58, i, POINTS);
            }
        }

        /** The place `i` of `n` around the edge of a box that is 300 wide, evenly spaced. */
        private static float[] around(float y, float h, int i, int n) {
            float s = (float) i / n * 2 * (300 + h);
            if (s < 300) return new float[] {s, y};
            s -= 300;
            if (s < h) return new float[] {300, y + s};
            s -= h;
            return s < 300 ? new float[] {300 - s, y + h} : new float[] {0, y + h - (s - 300)};
        }

        private void say(Canvas g, String words, Typeface face, float size, int color, float alpha, float x, float middle, Paint.Align align) {
            p.setTypeface(face);
            p.setTextSize(size);
            p.setTextAlign(align);
            p.setColor(color);
            p.setAlpha(Math.round(255 * alpha));
            g.drawText(words, x, middle - (p.ascent() + p.descent()) / 2, p);
        }

        @Override void draw(Canvas g, float all) {
            float ms = all - BREAKS, k = getHeight() / 262f, old = still ? 0 : 1 - part(ms, 0, 160), is = still ? 1 : part(ms, 1560, 1880);
            Context c = getContext();
            g.translate((getWidth() - 300 * k) / 2, 8 * k);
            g.scale(k, k);
            if (old > 0) {
                say(g, "Sign in", plain, 19, c.getColor(R.color.ink), old, 0, 31, Paint.Align.LEFT);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(1.4f);
                p.setColor(0xff5d534d);
                p.setAlpha(Math.round(255 * old));
                for (int i = 0; i < 2; i++) g.drawRoundRect(.7f, FIELDS[i] + .7f, 299.3f, FIELDS[i] + 41.3f, 10, 10, p);
                p.setStyle(Paint.Style.FILL);
                p.setColor(0xff4a423d);
                p.setAlpha(Math.round(255 * old));
                g.drawRoundRect(0, FIELDS[2], 300, FIELDS[2] + 42, 10, 10, p);
                say(g, "Email", plain, 15, c.getColor(R.color.dim), old, 16, 77.5f, Paint.Align.LEFT);
                say(g, "Password", plain, 15, c.getColor(R.color.dim), old, 16, 128.5f, Paint.Align.LEFT);
                p.setUnderlineText(true);
                say(g, "Forgot password?", plain, 13, c.getColor(R.color.mid), old, 0, 168, Paint.Align.LEFT);
                p.setUnderlineText(false);
                say(g, "Sign in", plain, 15, c.getColor(R.color.ink), old, 150, 207.5f, Paint.Align.CENTER);
            }
            if (is > 0) {
                p.setColor(KEY);
                p.setAlpha(Math.round(255 * is));
                g.drawRoundRect(0, 94, 300, 152, 29, 29, p);
                String words = "Continue with your Allodial Key";
                p.setTypeface(strong);
                p.setTextSize(15.5f);
                float x = (300 - 31 - p.measureText(words)) / 2;
                sign(g, key, is, x, 113, 20);
                say(g, words, strong, 15.5f, 0xff1a110c, is, x + 31, 123, Paint.Align.LEFT);
            }
            if (ms <= 0 || still) return;
            p.setColor(KEY);
            p.setAlpha(Math.round(242 * (1 - part(ms, 1720, 1900))));
            float wide = soft(part(ms, 0, 850));
            for (int i = 0; i < POINTS; i++) {
                float home = soft(part(ms, 700 + r[i] * 250, 1450 + r[i] * 250));
                float x = from[i][0] + (r[i + POINTS] - .5f) * 210 * wide, y = from[i][1] + (r[i + 2 * POINTS] - .5f) * 190 * wide;
                g.drawCircle(x + (to[i][0] - x) * home, y + (to[i][1] - y) * home, 1.7f, p);
            }
        }
    }

    /** Plots with a site on each and the Allodial apps in the middle. The login of the sites turns into a key, one after the other. */
    static final class Sites extends Moving {
        private static final int[] APPS = {R.drawable.app_drive, R.drawable.app_docs, R.drawable.app_sheets, R.drawable.app_slides, R.drawable.app_forms,
            R.drawable.app_notes, R.drawable.app_contacts, R.drawable.app_calendar, R.drawable.app_mail, R.drawable.app_photos, R.drawable.app_pdf, R.drawable.app_messages};
        private static final int[] COLORS = {0xff63c2a8, 0xff86b3f2, 0xff83cc7f, 0xffb4c1d1, 0xffbfa1f0, 0xffe6cf57, 0xff6fc3dd, 0xfff594a9, 0xff9fb0fa, 0xffe79be0,
            0xfff79a8f, 0xff5fd0ab};
        private static final String[] NAMES = {"Shop", "News", "Forum", "Bank", null, "Doctor", "Game", "Tickets", "School"};
        private static final int[] SIGNS = {R.drawable.site_shop, R.drawable.site_news, R.drawable.site_forum, R.drawable.site_bank, 0, R.drawable.site_doctor,
            R.drawable.site_game, R.drawable.site_tickets, R.drawable.site_school};
        private static final int GRAY = 0xff8d8079, W = 100, H = 82, FIRST = 1060, EACH = 380;
        private final int from;
        private final float top;
        private final float[] far;
        private final Path[] plots = new Path[9];
        private final Drawable[] signs = new Drawable[9], apps = new Drawable[12];
        private final Drawable key;
        private final Paint p = ink(0), fade = new Paint();

        /** With 2 `rows` the first one stays away, for a small phone. `top` is what lies under the name of the page, in dp. */
        Sites(Context c, int rows, float top) {
            super(c, "Eight kinds of sites around the Allodial apps, among them a shop, a bank and a school. Their login turns into a key, one after the other.",
                FIRST + (3 * rows - 2) * EACH + 500);
            from = 3 - rows;
            this.top = top;
            List<float[]> lines = new ArrayList<>();
            for (int i = -5; i < 9; i++) for (int j = -6; j < 10; j++) {
                double[] a = corner(i, j), b = corner(i + 1, j), d = corner(i, j + 1);
                lines.add(new float[] {(float) a[0], (float) a[1], (float) b[0], (float) b[1], (float) a[0], (float) a[1], (float) d[0], (float) d[1]});
            }
            far = new float[lines.size() * 8];
            for (int i = 0; i < lines.size(); i++) System.arraycopy(lines.get(i), 0, far, 8 * i, 8);
            for (int k = 0; k < 9; k++) {
                int i = k % 3, j = k / 3;
                plots[k] = KeyArt.around(new double[][] {corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)}, true);
                if (SIGNS[k] != 0) signs[k] = Look.icon(c, SIGNS[k], GRAY);
            }
            for (int k = 0; k < 12; k++) apps[k] = Look.icon(c, APPS[k], COLORS[k]);
            key = Look.icon(c, R.drawable.key, KEY);
            p.setTypeface(face(c, 400));
            p.setTextSize(9.6f);
            fade.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
            setLayerType(LAYER_TYPE_HARDWARE, null);
        }

        private static double[] corner(int i, int j) { return new double[] {i * W + (some(i, j, 5) - .5) * 11, j * H + (some(i, j, 6) - .5) * 9}; }

        @Override protected void onSizeChanged(int w, int h, int ow, int oh) {
            float low = 14 * getResources().getDisplayMetrics().density / h;
            fade.setShader(new LinearGradient(0, 0, 0, h, new int[] {0, 0xff000000, 0xff000000, 0}, new float[] {0, .17f, 1 - low, 1}, Shader.TileMode.CLAMP));
        }

        private Paint line(int color, float width, float alpha) {
            p.setStyle(Paint.Style.STROKE);
            p.setColor(color);
            p.setAlpha(Math.round(255 * alpha));
            p.setStrokeWidth(width);
            return p;
        }

        private Paint fill(int color, float alpha) {
            p.setStyle(Paint.Style.FILL);
            p.setColor(color);
            p.setAlpha(Math.round(255 * alpha));
            return p;
        }

        @Override void draw(Canvas g, float ms) {
            Context c = getContext();
            float dp = getResources().getDisplayMetrics().density, w = getWidth(), h = getHeight(), rows = 3 - from, room = h - (top + 18) * dp;
            float s = Math.min((w - 20 * dp) / 306, room / (rows * H + 6));
            g.save();
            g.translate(w / 2, top * dp + room / 2);
            g.scale(s, s);
            g.translate(-150, -(from + rows / 2) * H);
            g.drawLines(far, line(0xff4d4039, .9f, .6f));
            int turn = 0;
            for (int k = from * 3; k < 9; k++) {
                if (k == 4) continue;
                float t = still ? 1 : part(ms, FIRST + turn * EACH, FIRST + turn * EACH + 400);
                turn++;
                plot(g, k, 0xff0f0d0c, Look.mix(0xff6d5a4e, KEY, t), 1 + .5f * t);
                g.save();
                g.translate(k % 3 * W + 10, k / 3 * H + 10);
                g.drawRoundRect(0, 0, 80, 62, 5, 5, fill(0xff1c1816, 1));
                g.drawRoundRect(0, 0, 80, 62, 5, 5, line(0xff453b35, 1, 1));
                g.drawLine(0, 15, 80, 15, p);
                p.setTextAlign(Paint.Align.LEFT);
                g.drawText(NAMES[k], 7, 11, fill(c.getColor(R.color.mid), 1));
                sign(g, signs[k], 1, 5, 23, 26.6f);
                if (t < 1) {
                    g.drawRoundRect(38, 21, 74, 29.5f, 2, 2, line(GRAY, 1, 1 - t));
                    g.drawRoundRect(38, 32.5f, 74, 41, 2, 2, p);
                    g.drawRoundRect(38, 45, 60, 54, 4.5f, 4.5f, fill(GRAY, 1 - t));
                }
                if (t > 0) {
                    g.drawRoundRect(38, 30, 74, 46, 8, 8, line(KEY, 1.4f, t));
                    g.drawLine(56, 38, 69, 38, line(KEY, 2.4f, t));
                    sign(g, key, t, 42.5f, 33, 10);
                }
                g.restore();
            }
            plot(g, 4, 0xff2c1f18, KEY, 2);
            p.setTextAlign(Paint.Align.CENTER);
            g.drawText("Allodial apps", 150, 1.5f * H - 23, fill(c.getColor(R.color.ink), 1));
            for (int k = 0; k < 12; k++) sign(g, apps[k], 1, 112 + k % 4 * 20.5f, 1.5f * H - 16 + k / 4 * 17, 14.6f);
            g.restore();
            g.drawRect(0, 0, w, h, fade);
        }

        private void plot(Canvas g, int k, int ground, int color, float width) {
            g.drawPath(plots[k], fill(ground, 1));
            g.drawPath(plots[k], line(color, width, 1));
        }
    }

    /**
     * The 12 words in two columns, three at each corner of the land that the key has in its drawing. The first time 128 points go to where the words are, 11 for each word and 7
     * for the last, whose other 4 are worked out from the rest. Then the points are the words, and the land closes around them.
     */
    static final class Words extends ViewGroup {
        private static final int POINTS = 128, SETTLED = 2350;
        private static final int[] TURN = {0, 2, 3, 1}; // the left column comes first, from its top to its bottom
        private final float[][] at = new float[4][];
        private final Paint p;
        private final Path ground = new Path();
        private final float widest;
        private final float[] r;
        private final int base, step;
        private final boolean small;
        private float fits = 1;
        private long began = -1;
        private float ms;
        private Runnable settled;

        /** `settled` is only given the first time, and is called when the points are the words. */
        Words(Context c, String of, String[] words, boolean small, int widest, Runnable settled) {
            super(c);
            setWillNotDraw(false);
            setLayoutDirection(LAYOUT_DIRECTION_LTR);
            p = ink(c.getColor(R.color.key));
            this.widest = widest;
            this.small = small;
            this.settled = settled;
            r = settled == null ? null : random(4 * POINTS);
            base = settled == null ? 60 : 2050;
            step = settled == null ? 110 : 130;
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
                TextView n = Look.text(c, "" + (i + 1), small ? 12 : 14, R.color.dim), w = Look.text(c, words[i], small ? 15 : 18, R.color.ink);
                w.setSingleLine();
                row.addView(n);
                row.addView(w);
                row.setContentDescription("Word " + (i + 1) + ", " + words[i]);
                if (settled != null) row.setAlpha(0);
                addView(row);
            }
            size();
        }

        private void size() {
            for (int i = 0; i < getChildCount(); i++) {
                ViewGroup row = (ViewGroup) getChildAt(i);
                TextView n = (TextView) row.getChildAt(0), w = (TextView) row.getChildAt(1);
                n.setTextSize((small ? 12 : 14) * fits);
                n.setMinWidth(Math.max(Math.round(Look.dp(getContext(), small ? 22 : 28) * fits), Math.round(n.getTextSize() * 1.6f)));
                w.setTextSize((small ? 15 : 18) * fits);
            }
        }

        private int longest() {
            int most = 0, free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED);
            for (int i = 0; i < getChildCount(); i++) {
                getChildAt(i).measure(free, free);
                most = Math.max(most, getChildAt(i).getMeasuredWidth());
            }
            return most;
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            postOnAnimation(this::moved);
        }

        private void moved() {
            long now = android.view.animation.AnimationUtils.currentAnimationTimeMillis();
            if (began < 0) began = now;
            ms = Look.moves() ? now - began : 10_000;
            if (r != null) for (int i = 0; i < getChildCount(); i++) getChildAt(i).setAlpha(part(ms, 1480 + i * 45, 1780 + i * 45));
            if (settled != null && ms >= SETTLED) {
                Runnable s = settled;
                settled = null;
                s.run();
            }
            invalidate();
            if (ms < base + 4 * step + 700 && isAttachedToWindow()) postOnAnimation(this::moved);
        }

        @Override protected void onMeasure(int width, int height) {
            int w = Math.min(MeasureSpec.getSize(width), Look.dp(getContext(), widest)), h = w * 29 / 40;
            // All of them get as small as the longest one needs, so that no word runs into the number beside it.
            float room = w * .375f;
            for (int i = 0; i < 4 && longest() > room; i++) {
                fits *= room / longest() * .99f;
                size();
            }
            // With large letters the land grows, so that no word lies on another.
            int need = 0;
            for (int i = 0; i < getChildCount(); i++) need = Math.max(need, getChildAt(i).getMeasuredHeight());
            setMeasuredDimension(MeasureSpec.getSize(width), Math.max(h, Math.round(need * 6 / .69f)));
        }

        /** They are read aloud from 1 to 12, and not as they lie on the sheet. */
        @Override public void addChildrenForAccessibility(java.util.ArrayList<View> out) { for (int i = 0; i < getChildCount(); i++) out.add(getChildAt(i)); }

        private float left() { return (getWidth() - wide()) / 2; }

        private float wide() { return Math.min(getWidth(), Look.dp(getContext(), widest)); }

        @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
            float w = wide(), h = b - t, top = h * .125f, all = h * .73f, one = all * .92f / 6;
            for (int i = 0; i < getChildCount(); i++) {
                View v = getChildAt(i);
                int row = i % 6;
                float x = left() + w * (.13f + (i / 6) * .395f), y = top + row * one + (row > 2 ? all * .08f : 0) + (one - v.getMeasuredHeight()) / 2;
                v.layout(Math.round(x), Math.round(y), Math.round(x) + v.getMeasuredWidth(), Math.round(y) + v.getMeasuredHeight());
            }
        }

        /** When the stone at corner `i` is there. */
        private int stone(int i) { return base + step * (TURN[i] + 1); }

        @Override protected void onDraw(Canvas g) {
            g.save();
            g.translate(left(), 0);
            g.scale(wide() / 400, getHeight() / 290f);
            p.setStyle(Paint.Style.FILL);
            p.setAlpha(Math.round(31 * part(ms, base + 4 * step, base + 4 * step + 700)));
            g.drawPath(ground, p);
            p.setAlpha(255);
            p.setStrokeWidth(2.4f);
            for (int i = 0; i < 4; i++) {
                float[] a = at[i], b = at[(i + 1) % 4];
                int from = Math.max(stone(i), stone((i + 1) % 4));
                float side = out(part(ms, from, from + 550));
                if (side > 0) g.drawLine(a[0], a[1], a[0] + (b[0] - a[0]) * side, a[1] + (b[1] - a[1]) * side, p);
            }
            for (int i = 0; i < 4; i++) {
                float is = out(part(ms, stone(i), stone(i) + 420));
                if (is > 0) g.drawCircle(at[i][0], at[i][1], 8 * is, p);
            }
            g.restore();
        }

        @Override protected void dispatchDraw(Canvas g) {
            super.dispatchDraw(g);
            if (r == null || ms > 2500 || !Look.moves()) return;
            float dp = getResources().getDisplayMetrics().density, w = getWidth(), h = getHeight();
            for (int i = 0; i < POINTS; i++) {
                int word = i / 11, k = i % 11, many = word == 11 ? 7 : 11, late = word * 45;
                ViewGroup row = (ViewGroup) getChildAt(word);
                View v = row.getChildAt(1);
                float ex = row.getLeft() + v.getLeft() + (k + .5f) / many * v.getWidth(), ey = row.getTop() + row.getHeight() / 2f + ((float) some(word, k, 2) - .5f) * 9 * dp;
                float bx = 6 * dp + r[i] * (w - 12 * dp), by = 6 * dp + r[i + POINTS] * (h - 12 * dp), wait = r[i + 2 * POINTS] * 160;
                float go = soft(part(ms, 480 + wait, 1250 + late + wait));
                // Each is a yes or a no until it settles.
                boolean is = ms > 480 || ((int) (r[i + 3 * POINTS] * (1 << 20)) >> (int) (ms / 70) % 20 & 1) == 1;
                p.setAlpha(Math.round(255 * (is ? .9f : .2f) * (1 - part(ms, 1500 + late, 1760 + late))));
                g.drawCircle(bx + (ex - bx) * go, by + (ey - by) * go, (2.1f - .5f * go) * dp, p);
            }
        }
    }

    /** A page of somebody else, so it doesn't look like ours. `go` is what its button does, and without it somebody is signed in already. */
    static View shop(Context c, Runnable go) {
        LinearLayout s = Look.column(c), top = Look.row(c), in = Look.column(c);
        s.setBackground(Look.round(0xfff4f1ea, Look.dp(c, 16)));
        s.setClipToOutline(true);
        int side = Look.dp(c, 16);
        top.setPadding(side, Look.dp(c, 11), side, Look.dp(c, 11));
        top.setBackgroundColor(0xffdfe8df);
        TextView name = Look.text(c, "Sample shop", 15, R.color.ink), is = Look.text(c, go != null ? "Sign in" : "You’re signed in", 13, R.color.ink);
        name.setTypeface(Typeface.create(Typeface.SERIF, Typeface.BOLD));
        Look.add(top, name, 0, 0, 1);
        top.addView(is);
        s.addView(top);
        in.setPadding(side, Look.dp(c, 24), side, Look.dp(c, 26));
        in.setGravity(android.view.Gravity.CENTER_HORIZONTAL);
        TextView one = Look.text(c, go != null ? "No email and no password needed" : "Welcome. The shop knows you as", 14, R.color.mid);
        Look.add(in, one, 0).setGravity(android.view.Gravity.CENTER);
        if (go != null) {
            TextView b = Look.pill(c, Look.FULL, "Continue with your Allodial Key", go);
            Look.press(b, Look.round(0xff1a110c, Look.dp(c, 25)), Look.dp(c, 25), go);
            b.setTextColor(0xfff6c5a6);
            b.setTextSize(14.5f);
            Drawable k = Look.icon(c, R.drawable.key, 0xfff6c5a6);
            k.setBounds(0, 0, Look.dp(c, 20), Look.dp(c, 20));
            b.setCompoundDrawablesRelative(k, null, null, null);
            b.setCompoundDrawablePadding(Look.dp(c, 10));
            Look.add(in, b, 14, LinearLayout.LayoutParams.WRAP_CONTENT, 0);
        } else {
            TextView n = Look.text(c, "7c1e 09ab f3d2 58e0", 16, R.color.ink), two = Look.text(c, "This key is only for this shop.", 14, R.color.mid);
            n.setTypeface(Typeface.MONOSPACE);
            n.setTextColor(0xff23201c);
            Look.add(in, n, 10).setGravity(android.view.Gravity.CENTER);
            Look.add(in, two, 10).setGravity(android.view.Gravity.CENTER);
            two.setTextColor(0xff5c554c);
        }
        name.setTextColor(0xff23201c);
        is.setTextColor(0xff23201c);
        one.setTextColor(0xff5c554c);
        s.addView(in);
        return s;
    }
}
