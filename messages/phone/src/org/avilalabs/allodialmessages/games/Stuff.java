package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.util.LruCache;
import java.util.function.Supplier;

/**
 * Wood, cloth, stones and carved pieces, worked out dot by dot under one light that comes from above and a little from the left. What was
 * made once is kept for a while.
 */
final class Stuff {
    private static final LruCache<String, Bitmap> KEPT = new LruCache<>(40 << 20) {
        @Override protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };
    private static final float LX = -.46f, LY = -.60f, LZ = .655f;

    private Stuff() { }

    static Bitmap kept(String key, Supplier<Bitmap> make) {
        Bitmap b = KEPT.get(key);
        if (b == null) {
            b = make.get();
            KEPT.put(key, b);
        }
        return b;
    }

    // -- colors

    static int shade(int c, float by) {
        float r = Color.red(c), g = Color.green(c), b = Color.blue(c);
        if (by < 0) return Color.argb(Color.alpha(c), (int) (r * (1 + by)), (int) (g * (1 + by)), (int) (b * (1 + by)));
        return Color.argb(Color.alpha(c), (int) (r + (255 - r) * by), (int) (g + (255 - g) * by), (int) (b + (255 - b) * by));
    }

    static int blend(int a, int b, float t) {
        return Color.argb((int) GameView.mix(Color.alpha(a), Color.alpha(b), t), (int) GameView.mix(Color.red(a), Color.red(b), t),
            (int) GameView.mix(Color.green(a), Color.green(b), t), (int) GameView.mix(Color.blue(a), Color.blue(b), t));
    }

    static int clear(int c, float a) { return c & 0xffffff | (int) (255 * GameView.clamp(a, 0, 1)) << 24; }

    static int dot(int c, float light, float shine, float a) {
        int alpha = (int) (255 * GameView.clamp(a, 0, 1));
        // Bitmaps keep their colors already multiplied, but setPixels takes them plain.
        return alpha << 24 | part((c >> 16 & 255) * light + shine) << 16 | part((c >> 8 & 255) * light + shine) << 8
            | part((c & 255) * light + shine);
    }

    private static int part(float x) { return x < 0 ? 0 : x > 255 ? 255 : (int) x; }

    // -- noise

    private static float hash(int x, int y) {
        int h = x * 374761393 + y * 668265263;
        h = (h ^ h >>> 13) * 1274126177;
        return ((h ^ h >>> 16) & 0xffff) / 65535f;
    }

    static float noise(float x, float y) {
        int i = (int) Math.floor(x), j = (int) Math.floor(y);
        float u = x - i, w = y - j;
        u = u * u * (3 - 2 * u);
        w = w * w * (3 - 2 * w);
        return GameView.mix(GameView.mix(hash(i, j), hash(i + 1, j), u), GameView.mix(hash(i, j + 1), hash(i + 1, j + 1), u), w);
    }

    /** A board of wood with its grain from top to bottom. `d` is how many dots one dp has. */
    static Bitmap wood(int w, int h, int color, int seed, float d) {
        return kept("wood" + w + "," + h + "," + color + "," + seed, () -> {
            int ww = Math.max(1, w / 2), hh = Math.max(1, h / 2);
            int[] px = new int[ww * hh];
            float s = 2 / d;
            for (int y = 0; y < hh; y++) {
                for (int x = 0; x < ww; x++) {
                    float a = x * s, b = y * s;
                    float bend = noise(a * .012f + seed, b * .004f) * 9 + noise(a * .05f, b * .01f + seed) * 1.3f;
                    float ring = (a * .055f + bend) % 1;
                    float line = ring < .82f ? ring / .82f : (1 - ring) / .18f;
                    float fine = noise(a * 1.9f, b * .045f + seed) - .5f, pore = noise(a * 2.6f + 7, b * .11f) > .86f ? -.035f : 0;
                    float l = 1 - .075f * line + .07f * fine + pore + .05f * (noise(a * .02f, b * .008f + 3) - .5f);
                    px[y * ww + x] = dot(color, l, 0, 1);
                }
            }
            return Bitmap.createBitmap(px, ww, hh, Bitmap.Config.ARGB_8888);
        });
    }

    /** Woven cloth, or paper if `rough` is small. */
    static Bitmap cloth(int w, int h, int color, float rough) {
        return kept("cloth" + w + "," + h + "," + color + "," + rough, () -> {
            int ww = Math.max(1, w / 2), hh = Math.max(1, h / 2);
            int[] px = new int[ww * hh];
            for (int y = 0; y < hh; y++)
                for (int x = 0; x < ww; x++) {
                    float weave = ((x + y) % 2 == 0 ? .5f : -.5f) * .5f + hash(x, y) - .5f;
                    float cloud = noise(x * .02f, y * .02f) + noise(x * .07f, y * .07f) * .5f - .75f;
                    px[y * ww + x] = dot(color, 1 + rough * (weave + .6f * cloud), 0, 1);
                }
            return Bitmap.createBitmap(px, ww, hh, Bitmap.Config.ARGB_8888);
        });
    }

    // -- round and carved things

    /** How light a level place is, and how much it shines, for `dot`. */
    static float[] level(float gloss) {
        float hz = .91f;
        return new float[] {.40f + .17f * .5f + .62f * LZ, (float) Math.pow(hz, 38) * 170 * gloss + (float) Math.pow(hz, 7) * 26 * gloss};
    }

    /** What light does to a place that faces this way. */
    static int lit(int color, float nx, float ny, float nz, float gloss, float dim, float a) {
        float l = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx /= l;
        ny /= l;
        nz /= l;
        float straight = Math.max(0, nx * LX + ny * LY + nz * LZ);
        // Halfway between the light and the eye.
        float hz = nz * .91f + nx * LX * .55f + ny * LY * .55f;
        float shine = hz <= 0 ? 0 : (float) Math.pow(Math.min(1, hz), 38) * 170 * gloss + (float) Math.pow(Math.min(1, hz), 7) * 26 * gloss;
        float sky = .5f - .5f * ny;
        return dot(color, (.40f + .17f * sky + .62f * straight) * dim, shine * dim, a);
    }

    /** The height over the middle of something round, from the middle (0) to the edge (1), and its slope there. */
    interface Profile { float slope(float r); }

    /** Seen from above. */
    static Bitmap round(String key, int size, int color, float gloss, Profile f) {
        return kept(key + size + "," + color, () -> {
            int[] px = new int[size * size];
            float m = size / 2f;
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++) {
                    float a = (x + .5f - m) / m, b = (y + .5f - m) / m, r = (float) Math.sqrt(a * a + b * b);
                    if (r > 1.02f) continue;
                    float s = f.slope(Math.min(r, .995f)), k = r < 1e-3f ? 0 : -s / r;
                    px[y * size + x] = lit(color, a * k, b * k, 1, gloss, 1, (1 - r) * m + .5f);
                }
            return Bitmap.createBitmap(px, size, size, Bitmap.Config.ARGB_8888);
        });
    }

    /** Flat, with a soft edge and a shallow hollow. */
    static Bitmap disc(int size, int color, float gloss) {
        return round("flat", size, color, gloss, r -> r > .74f ? -(float) Math.pow((r - .74f) / .26f, 1.6f) * 1.9f : r < .60f ? r * .16f : (.74f - r) * .6f);
    }

    /** A smooth pebble. */
    static Bitmap stone(int size, int color, float gloss) {
        return round("stone", size, color, gloss, r -> -r * .40f / (float) Math.sqrt(1.03f - r * r * .95f));
    }

    /**
     * Turned on a lathe and seen from the front, a little from above. `half` has pairs of height and half width, in hundredths from the
     * top.
     */
    static void turned(int[] px, int size, int color, float gloss, float... half) {
        int n = 800;
        float[] r = new float[n], s = new float[n];
        for (int i = 0; i < n; i++) {
            float y = i / 8f;
            r[i] = -1;
            for (int k = 0; k + 3 < half.length; k += 2) {
                if (y < half[k] || y > half[k + 2]) continue;
                float t = (y - half[k]) / Math.max(1e-3f, half[k + 2] - half[k]);
                // Smooth through the points.
                float p0 = k > 1 ? half[k - 1] : half[k + 1], p1 = half[k + 1], p2 = half[k + 3], p3 = k + 5 < half.length ? half[k + 5] : p2;
                r[i] = Math.max(0, p1 + .5f * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))));
                break;
            }
        }
        for (int i = 2; i < n - 2; i++) s[i] = r[i] < 0 ? 0 : (Math.max(0, r[i + 2]) - Math.max(0, r[i - 2])) * 2f;
        float one = 100f / size;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                int hits = 0;
                float sa = 0, sr = 0, sg = 0, sb = 0;
                for (int q = 0; q < 4; q++) {
                    float a = (x + .25f + .5f * (q % 2)) * one - 50, b = (y + .25f + .5f * (q / 2)) * one, at = b, c = 1, rr = 0;
                    boolean in = true;
                    for (int k = 0; k < 4 && in; k++) {
                        int i = Math.round(at * 8);
                        in = i >= 0 && i < n && r[i] >= 0;
                        if (!in) break;
                        rr = r[i];
                        c = (float) Math.sqrt(Math.max(0, 1 - a * a / Math.max(.01f, rr * rr)));
                        at = b - .13f * rr * c;
                    }
                    if (!in || Math.abs(a) >= rr) continue;
                    int i = Math.max(0, Math.min(n - 1, Math.round(at * 8)));
                    // Darker in the grooves.
                    float wide = 0;
                    for (int k = -20; k <= 20; k += 10) wide = Math.max(wide, r[Math.max(0, Math.min(n - 1, i + k))]);
                    int got = lit(color, a / rr, -s[i] * .8f, c + .05f, gloss, 1 - Math.min(.42f, Math.max(0, wide - rr) * .05f), 1);
                    hits++;
                    sr += got >> 16 & 255;
                    sg += got >> 8 & 255;
                    sb += got & 255;
                }
                sa = hits / 4f;
                if (hits == 0) continue;
                put(px, y * size + x, sr / hits, sg / hits, sb / hits, sa);
            }
        }
    }

    static void put(int[] px, int i, float r, float g, float b, float a) {
        int under = px[i];
        float ua = (under >>> 24) / 255f, oa = a + ua * (1 - a);
        if (oa <= 0) return;
        float k = ua * (1 - a);
        px[i] = part(oa * 255 + .5f) << 24 | part((r * a + (under >> 16 & 255) * k) / oa) << 16
            | part((g * a + (under >> 8 & 255) * k) / oa) << 8 | part((b * a + (under & 255) * k) / oa);
    }

    /** A flat shape, blown up like a cushion. `soft` is how far in its edge is round, in hundredths. */
    static void carved(int[] px, int all, int most, Path shape, float scale, int color, float gloss, float soft) {
        Path q = new Path(shape);
        Matrix t = new Matrix();
        t.setScale(scale, scale);
        q.transform(t);
        // Only where the shape is.
        RectF o = new RectF();
        q.computeBounds(o, true);
        int ox = Math.max(0, (int) o.left - 3), oy = Math.max(0, (int) o.top - 3);
        int w = Math.min(all, (int) o.right + 4) - ox, h = Math.min(most, (int) o.bottom + 4) - oy;
        if (w < 3 || h < 3) return;
        q.offset(-ox, -oy);
        Bitmap m = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        new Canvas(m).drawPath(q, new Paint(Paint.ANTI_ALIAS_FLAG));
        int[] mask = new int[w * h];
        m.getPixels(mask, 0, w, 0, 0, w, h);
        float[] f = new float[w * h];
        float far = soft * scale;
        for (int i = 0; i < f.length; i++) f[i] = mask[i] >>> 24 > 127 ? far : 0;
        // How far it is to the edge, forwards and backwards.
        for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++) near(f, y * w + x, -1, -w, -w - 1, -w + 1);
        for (int y = h - 2; y > 0; y--) for (int x = w - 2; x > 0; x--) near(f, y * w + x, 1, w, w + 1, w - 1);
        for (int i = 0; i < f.length; i++) {
            float k = 1 - Math.min(1, f[i] / far);
            f[i] = far * (float) Math.sqrt(1 - k * k) * .8f;
        }
        for (int k = 0; k < Math.max(2, (int) (scale * 1.6f)); k++) f = blur(f, w, h);
        for (int y = 1; y < h - 1; y++)
            for (int x = 1; x < w - 1; x++) {
                int i = y * w + x;
                float a = (mask[i] >>> 24) / 255f;
                if (a == 0) continue;
                int c = lit(color, f[i - 1] - f[i + 1], f[i - w] - f[i + w], 1.6f, gloss, 1, 1);
                put(px, (y + oy) * all + x + ox, c >> 16 & 255, c >> 8 & 255, c & 255, a);
            }
    }

    private static void near(float[] f, int i, int a, int b, int c, int e) {
        f[i] = Math.min(f[i], Math.min(Math.min(f[i + a], f[i + b]) + 1, Math.min(f[i + c], f[i + e]) + 1.414f));
    }

    private static float[] blur(float[] f, int w, int h) {
        float[] g = new float[f.length];
        for (int y = 1; y < h - 1; y++)
            for (int x = 1; x < w - 1; x++) {
                int i = y * w + x;
                g[i] = (f[i] * 4 + (f[i - 1] + f[i + 1] + f[i - w] + f[i + w]) * 2 + f[i - w - 1] + f[i - w + 1] + f[i + w - 1] + f[i + w + 1]) / 16;
            }
        return g;
    }

    // -- shadows and light

    /** A soft dark spot. */
    static void shadow(Canvas c, float x, float y, float rx, float ry, float dark) {
        Bitmap b = kept("shadow", () -> {
            int n = 64;
            int[] px = new int[n * n];
            for (int i = 0; i < n * n; i++) {
                float a = (i % n + .5f) / n * 2 - 1, e = (i / n + .5f) / n * 2 - 1, r = Math.min(1, (float) Math.sqrt(a * a + e * e));
                float k = 1 - r;
                px[i] = (int) (255 * k * k * (3 - 2 * k)) << 24;
            }
            return Bitmap.createBitmap(px, n, n, Bitmap.Config.ARGB_8888);
        });
        SHADOW.setAlpha((int) (255 * GameView.clamp(dark, 0, 1)));
        BOX.set(x - rx, y - ry, x + rx, y + ry);
        c.drawBitmap(b, null, BOX, SHADOW);
    }

    private static final Paint SHADOW = new Paint(Paint.FILTER_BITMAP_FLAG);
    private static final RectF BOX = new RectF();

    /** A lamp over the middle: lighter there and darker at the corners. */
    static Shader lamp(float w, float h, float light, float dark) {
        return new RadialGradient(w * .42f, h * .34f, Math.max(w, h) * .85f,
            new int[] {clear(0xffffff, light), 0, clear(0, dark)}, new float[] {0, .5f, 1}, Shader.TileMode.CLAMP);
    }

    private static final java.util.concurrent.ConcurrentHashMap<Integer, android.graphics.Typeface> INTER = new java.util.concurrent.ConcurrentHashMap<>();

    /** The letters in one weight. A paint would make them anew each time it changes its weight, and that takes longer than a picture may. */
    static android.graphics.Typeface inter(android.content.Context c, int weight) {
        return INTER.computeIfAbsent(weight, n -> {
            try {
                android.graphics.fonts.Font f = new android.graphics.fonts.Font.Builder(c.getResources(), R.font.inter).setFontVariationSettings("'wght' " + n).build();
                return new android.graphics.Typeface.CustomFallbackBuilder(new android.graphics.fonts.FontFamily.Builder(f).build()).setSystemFallback("sans-serif").build();
            } catch (java.io.IOException x) {
                return c.getResources().getFont(R.font.inter);
            }
        });
    }

    /** Pictures that are worked out dot by dot take a while, so all processors share the rows. */
    static void rows(int h, java.util.function.IntConsumer row) { java.util.stream.IntStream.range(0, h).parallel().forEach(row); }

    static Bitmap of(int[] px, int w, int h) { return Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888); }
}
