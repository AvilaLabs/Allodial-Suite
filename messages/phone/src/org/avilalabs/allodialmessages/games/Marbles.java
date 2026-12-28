package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;

/** The sixteen balls of the pool table. Each is worked out dot by dot, with its number where it has turned to. */
final class Marbles {
    private static final int[] COLORS = {0xfff4f0e6, 0xffe4b63f, 0xff2f62ad, 0xffc7403b, 0xff6b4d95, 0xffdd8da4, 0xff0d7a62, 0xff7d2c3b, 0xff1b1c1f};
    private static final int N = 26;
    private static final float[][] NUMBERS = new float[16][];

    final int size;
    private final float r;
    /** Where the light is. A table that lies on its side has it elsewhere. */
    private final float lx, ly, lz;
    private final Bitmap[] maps = new Bitmap[16];
    private final float[][] turned = new float[16][];
    private final boolean[] old = new boolean[16];
    private final int[] px;
    private final Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);

    Marbles(float r, boolean lies) {
        this.r = r;
        size = (int) Math.ceil(2 * r) + 2;
        px = new int[size * size];
        lx = lies ? .56f : -.42f;
        ly = lies ? -.42f : -.56f;
        lz = .714f;
        for (int i = 0; i < 16; i++) {
            maps[i] = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
            straight(i);
        }
    }

    /** So that its number can be read. */
    void straight(int i) {
        float a = i == 0 ? .5f : -.38f + (i * 37 % 11) * .07f, b = i == 0 ? .3f : .34f - (i * 53 % 13) * .055f;
        float ca = (float) Math.cos(a), sa = (float) Math.sin(a), cb = (float) Math.cos(b), sb = (float) Math.sin(b);
        turned[i] = new float[] {ca, sa * sb, sa * cb, 0, cb, -sb, -sa, ca * sb, ca * cb};
        old[i] = true;
    }

    /** Rolls on by so many radii, and turns about its upright axis. */
    void roll(int i, float x, float y, float z) {
        float a = (float) Math.sqrt(x * x + y * y + z * z);
        if (a < 1e-4f) return;
        float s = (float) Math.sin(a) / a, k = (1 - (float) Math.cos(a)) / (a * a);
        // The turning as a table of nine numbers, once and squared.
        float[] g = {0, -z, x, z, 0, y, -x, -y, 0}, q = new float[9], t = turned[i], n = new float[9];
        for (int u = 0; u < 3; u++)
            for (int v = 0; v < 3; v++) {
                float sq = g[u * 3] * g[v] + g[u * 3 + 1] * g[3 + v] + g[u * 3 + 2] * g[6 + v];
                q[u * 3 + v] = (u == v ? 1 : 0) + s * g[u * 3 + v] + k * sq;
            }
        for (int u = 0; u < 3; u++)
            for (int v = 0; v < 3; v++) n[u * 3 + v] = q[u * 3] * t[v] + q[u * 3 + 1] * t[3 + v] + q[u * 3 + 2] * t[6 + v];
        // Small errors must not add up.
        for (int u = 0; u < 3; u++) {
            float l = (float) Math.sqrt(n[u] * n[u] + n[3 + u] * n[3 + u] + n[6 + u] * n[6 + u]);
            n[u] /= l;
            n[3 + u] /= l;
            n[6 + u] /= l;
        }
        turned[i] = n;
        old[i] = true;
    }

    void draw(Canvas c, int i, float x, float y, float scale, float seen) {
        if (old[i]) render(i);
        p.setAlpha((int) (255 * seen));
        float h = size / 2f * scale;
        BOX.set(x - h, y - h, x + h, y + h);
        c.drawBitmap(maps[i], null, BOX, p);
    }

    private final android.graphics.RectF BOX = new android.graphics.RectF();

    private void render(int i) {
        old[i] = false;
        float[] m = turned[i], number = i == 0 ? null : number(i);
        int color = COLORS[i > 8 ? i - 8 : i], white = COLORS[0];
        float mid = size / 2f;
        java.util.Arrays.fill(px, 0);
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                float a = (x + .5f - mid) / r, b = (y + .5f - mid) / r, d = a * a + b * b, edge = (1 - (float) Math.sqrt(d)) * r + .5f;
                if (edge <= 0) continue;
                float c = (float) Math.sqrt(Math.max(0, 1 - d));
                // This place, seen from the ball.
                float u = a * m[0] + b * m[3] + c * m[6], v = a * m[1] + b * m[4] + c * m[7], w = a * m[2] + b * m[5] + c * m[8];
                float cr, cg, cb, t = i == 0 ? 0 : i <= 8 ? 1 : clamp((.56f - Math.abs(v)) * r * .8f + .5f), ink = 0;
                if (i == 0) {
                    // Three small dots, so that it can be seen turning.
                    float o = Math.max(Math.max(Math.abs(u), Math.abs(v)), Math.abs(w));
                    t = clamp((o - .972f) * r * 3.2f + .5f);
                    color = 0xff2c8a72;
                } else {
                    float far = (float) Math.sqrt(u * u + v * v);
                    t *= 1 - clamp((.47f - far) * r + .5f);
                    if (far < .45f) ink = at(number, (w > 0 ? u : -u) / .9f + .5f, v / .9f + .5f);
                }
                cr = (white >> 16 & 255) * (1 - t) + (color >> 16 & 255) * t;
                cg = (white >> 8 & 255) * (1 - t) + (color >> 8 & 255) * t;
                cb = (white & 255) * (1 - t) + (color & 255) * t;
                cr += (26 - cr) * ink;
                cg += (27 - cg) * ink;
                cb += (30 - cb) * ink;
                float straight = Math.max(0, a * lx + b * ly + c * lz), l = .30f + .16f * c + .66f * straight;
                // The lamp in the lacquer, a second weaker one, and the cloth from below.
                float hx = lx * .55f, hy = ly * .55f, h = a * hx + b * hy + c * .925f, h2 = h * h, h8 = h2 * h2 * h2 * h2;
                float shine = h <= 0 ? 0 : (float) Math.pow(h, 170) * 215 + h8 * h8 * 22;
                float rim = (1 - c) * (1 - c), cloth = rim * Math.max(0, -(a * lx + b * ly)) * 60;
                l *= 1 - .35f * rim * rim;
                px[y * size + x] = (int) (255 * Math.min(1, edge)) << 24 | part(cr * l + shine + cloth * .3f) << 16
                    | part(cg * l + shine + cloth) << 8 | part(cb * l + shine + cloth * .8f);
            }
        }
        maps[i].setPixels(px, 0, size, 0, 0, size, size);
    }

    private static float clamp(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

    private static int part(float x) { return x > 255 ? 255 : (int) x; }

    private static float at(float[] map, float x, float y) {
        x = x * N - .5f;
        y = y * N - .5f;
        int i = (int) x, k = (int) y;
        if (x < 0 || y < 0 || i >= N - 1 || k >= N - 1) return 0;
        float u = x - i, v = y - k;
        return (map[k * N + i] * (1 - u) + map[k * N + i + 1] * u) * (1 - v) + (map[k * N + N + i] * (1 - u) + map[k * N + N + i + 1] * u) * v;
    }

    private static synchronized float[] number(int i) {
        if (NUMBERS[i] != null) return NUMBERS[i];
        Bitmap b = Bitmap.createBitmap(N, N, Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTypeface(Typeface.create(Typeface.DEFAULT, 700, false));
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(i > 9 ? N * .58f : N * .74f);
        p.setLetterSpacing(i > 9 ? -.07f : 0);
        p.setColor(0xff000000);
        new Canvas(b).drawText("" + i, N / 2f, N / 2f - (p.ascent() + p.descent()) / 2, p);
        int[] px = new int[N * N];
        b.getPixels(px, 0, N, 0, 0, N, N);
        float[] m = new float[N * N];
        for (int k = 0; k < m.length; k++) m[k] = (px[k] >>> 24) / 255f;
        return NUMBERS[i] = m;
    }
}
