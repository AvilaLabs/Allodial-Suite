package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BlendMode;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import java.util.Random;

/** What happens over the whole conversation. Touches go through it, and it is over in a few seconds. */
final class Sky extends View {
    static final int SLAM = 1, LOUD = 2, GENTLE = 3, HIDDEN = 4, BALLOONS = 5, CONFETTI = 6, FIREWORKS = 7, LASERS = 8, HEART = 9, ECHO = 10,
        SPOTLIGHT = 11;
    /** How long each of them takes, in milliseconds. */
    static final int[] LONG = {0, 0, 0, 0, 0, 5200, 4600, 5200, 3600, 3000, 3000, 3600};
    private static final int[] COLORS = {0xff1d8a72, 0xff63c2a8, 0xffe6b84a, 0xff5a86c4, 0xffb79be0, 0xffe0705f};

    private final float d;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG), q = new Paint(Paint.ANTI_ALIAS_FLAG), hole = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final RectF r = new RectF();
    /** The message it belongs to. */
    private final RectF from = new RectF();
    private final Random random = new Random();
    private float[][] things = {};
    private Shader[] shaders = {};
    private Bitmap echo;
    private int kind;
    private long began;
    private Beams beams;
    private View lit;
    /** How dark it gets for fireworks. */
    float dusk = .88f;

    Sky(Context on) {
        super(on);
        d = on.getResources().getDisplayMetrics().density;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        hole.setBlendMode(BlendMode.DST_OUT);
    }

    void stop() {
        kind = 0;
        echo = null;
        lit = null;
        invalidate();
    }

    void go(int kind, Line of) {
        stop();
        if (!Look.moves() || kind < BALLOONS || kind > SPOTLIGHT || of.body == null) return;
        View b = of.body;
        int[] at = new int[2], here = new int[2];
        of.getLocationInWindow(at);
        getLocationInWindow(here);
        from.set(0, 0, b.getWidth(), b.getHeight());
        from.offset(at[0] - here[0] + b.getX(), at[1] - here[1] + b.getY());
        lit = b;
        if (kind == HEART) of.beat();
        if (kind == ECHO) {
            echo = Bitmap.createBitmap(Math.max(1, b.getWidth() + dp(16)), Math.max(1, Math.min(b.getHeight() + dp(16), dp(500))), Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(echo);
            c.translate(dp(8), dp(8));
            b.draw(c);
        }
        begins(kind);
    }

    /** Over a call, where there is no message: balloons, confetti, fireworks or a heart, which begins at `at`. */
    void go(int kind, RectF at) {
        stop();
        if (!Look.moves() || kind != BALLOONS && kind != CONFETTI && kind != FIREWORKS && kind != HEART) return;
        from.set(at);
        begins(kind);
    }

    boolean busy() { return kind != 0 && System.nanoTime() - began < LONG[kind] * 1_000_000L; }

    private void begins(int kind) {
        this.kind = kind;
        int n = switch (kind) {
            case BALLOONS -> 16;
            case CONFETTI -> 170;
            case FIREWORKS -> 9;
            case ECHO -> 46;
            default -> 0;
        };
        things = new float[n][8];
        for (float[] t : things) for (int i = 0; i < t.length; i++) t[i] = random.nextFloat();
        if (kind == BALLOONS) {
            shaders = new Shader[COLORS.length];
            // On a balloon of the size 1.
            for (int i = 0; i < COLORS.length; i++) shaders[i] = new RadialGradient(-.32f, -.42f, 1.75f, new int[] {
                Look.mix(COLORS[i], -1, .62f), COLORS[i], Look.mix(COLORS[i], 0xff000000, .3f)}, new float[] {0, .42f, 1}, Shader.TileMode.CLAMP);
        }
        if (kind == LASERS && Build.VERSION.SDK_INT >= 33) beams = new Beams();
        began = System.nanoTime();
        invalidate();
    }

    private int dp(float v) { return Math.round(v * d); }

    /** From 0 to 1 while t goes from a to b, softly at both ends. */
    private static float ease(float t, float a, float b) {
        float x = Look.clamp((t - a) / (b - a), 0, 1);
        return x * x * (3 - 2 * x);
    }

    private static float out(float x) { return 1 - (float) Math.pow(1 - Look.clamp(x, 0, 1), 3); }

    @Override protected void onDraw(Canvas c) {
        if (kind == 0) return;
        float t = (System.nanoTime() - began) / 1e9f, all = LONG[kind] / 1000f;
        if (t > all) {
            stop();
            return;
        }
        switch (kind) {
            case BALLOONS -> balloons(c, t);
            case CONFETTI -> confetti(c, t, all);
            case FIREWORKS -> fireworks(c, t, all);
            case LASERS -> lasers(c, t, all);
            case HEART -> heart(c, t, all);
            case ECHO -> echo(c, t, all);
            default -> spotlight(c, t, all);
        }
        postInvalidateOnAnimation();
    }

    private void balloons(Canvas c, float t) {
        float w = getWidth(), h = getHeight();
        for (int i = 0; i < things.length; i++) {
            float[] s = things[i];
            // The far ones are small and come first.
            float near = i / (float) things.length, size = d * (23 + 27 * near), late = s[2] * 1.5f;
            float v = (h + size * 7) / (3.5f - .9f * near), y = h + size * 1.6f - v * (t - late);
            if (t < late || y < -size * 5) continue;
            float sway = (float) Math.sin(t * (1.1f + s[3]) + s[4] * 6.3f), x = w * (.06f + .88f * ((i * .618f + s[0] * .1f) % 1)) + sway * d * 13;
            c.save();
            c.translate(x, y);
            c.rotate(sway * 6);
            q.setStyle(Paint.Style.STROKE);
            q.setStrokeWidth(d);
            q.setColor(0x66888888);
            path.rewind();
            path.moveTo(0, size * 1.2f);
            float bend = (float) Math.sin(t * 2.4f + s[5] * 6) * size * .22f;
            path.cubicTo(bend, size * 1.8f, -bend, size * 2.4f, bend * .6f, size * 3.1f);
            c.drawPath(path, q);
            c.scale(size, size);
            p.setShader(shaders[i % shaders.length]);
            p.setAlpha(242);
            path.rewind();
            path.moveTo(0, -1.12f);
            path.cubicTo(.66f, -1.12f, 1.02f, -.62f, .98f, -.08f);
            path.cubicTo(.93f, .5f, .36f, .98f, .06f, 1.14f);
            path.lineTo(.13f, 1.27f);
            path.lineTo(-.13f, 1.27f);
            path.lineTo(-.06f, 1.14f);
            path.cubicTo(-.36f, .98f, -.93f, .5f, -.98f, -.08f);
            path.cubicTo(-1.02f, -.62f, -.66f, -1.12f, 0, -1.12f);
            c.drawPath(path, p);
            q.setStyle(Paint.Style.FILL);
            q.setColor(0x59ffffff);
            c.rotate(-32);
            r.set(-.3f, -.98f, .06f, -.62f);
            c.drawOval(r, q);
            c.restore();
        }
        p.setShader(null);
    }

    private void confetti(Canvas c, float t, float all) {
        float w = getWidth(), h = getHeight();
        for (int i = 0; i < things.length; i++) {
            float[] s = things[i];
            boolean left = i % 2 == 0;
            float late = (i % 3) * .16f + s[7] * .1f, a = t - late;
            if (a < 0) continue;
            // Shot from both lower corners, slowed down by the air, and then it sinks.
            float turn = (float) Math.toRadians(52 + 34 * s[0]), push = h * (.85f + .95f * s[1]), slow = 2.1f + s[2];
            float gone = (1 - (float) Math.exp(-slow * a)) / slow, x = (float) Math.cos(turn) * push * gone * .8f;
            float y = h * 1.02f - (float) Math.sin(turn) * push * gone * 1.7f + d * (105 + 70 * s[3]) * Math.max(0, a - .25f) * Math.min(1, a);
            x = left ? x - d * 10 : w + d * 10 - x;
            x += (float) Math.sin(a * (2 + 2 * s[4]) + s[5] * 6) * d * 15 * Math.min(1, a);
            if (y > h + d * 20 || y < -d * 30) continue;
            float flip = (float) Math.cos(a * (5 + 7 * s[6]) + s[5] * 6);
            int color = COLORS[i % COLORS.length];
            // Its back is darker, so one sees that it turns.
            p.setColor(flip > 0 ? color : Look.mix(color, 0xff000000, .24f));
            p.setAlpha((int) (255 * Look.clamp((all - t) * 2.2f, 0, 1)));
            c.save();
            c.translate(x, y);
            c.rotate(a * 260 * (s[2] - .5f) + 360 * s[3]);
            c.scale(1, Math.max(.08f, Math.abs(flip)));
            float k = d * (3.4f + 2.4f * s[4]);
            if (i % 5 == 0) c.drawCircle(0, 0, k * .9f, p);
            else if (i % 5 == 1) {
                r.set(-k * 2.2f, -k * .42f, k * 2.2f, k * .42f);
                c.drawRoundRect(r, k * .4f, k * .4f, p);
            } else c.drawRect(-k, -k * 1.45f, k, k * 1.45f, p);
            c.restore();
        }
    }

    /** It gets dark, and what belongs to the light is left out of that. */
    private void night(Canvas c, float a) { c.drawColor(Look.mix(0x00060b10, 0xff060b10, a)); }

    private void fireworks(Canvas c, float t, float all) {
        float w = getWidth(), h = getHeight();
        night(c, dusk * ease(t, 0, .5f) * (1 - ease(t, all - .7f, all)));
        q.setStyle(Paint.Style.STROKE);
        q.setStrokeCap(Paint.Cap.ROUND);
        p.setStyle(Paint.Style.FILL);
        for (int i = 0; i < things.length; i++) {
            float[] s = things[i];
            float begin = .1f + i * .36f + s[0] * .12f, rise = .72f, a = t - begin;
            if (a < 0) continue;
            float x = w * (.14f + .72f * ((i * .618f + .2f + s[1] * .12f) % 1)), top = h * (.14f + .32f * s[2]);
            int color = Look.mix(COLORS[(i * 2 + (int) (s[3] * 2)) % COLORS.length], -1, .22f);
            if (a < rise) {
                float u = out(a / rise), y = h + (top - h) * u, y2 = h + (top - h) * out(a / rise - .13f);
                q.setStrokeWidth(2.2f * d);
                q.setShader(new LinearGradient(x, y, x, y2 + 1, 0xffffeec4, 0x00ffeec4, Shader.TileMode.CLAMP));
                c.drawLine(x, y, x, y2, q);
                q.setShader(null);
                continue;
            }
            float b = a - rise, life = 1.75f;
            if (b > life) continue;
            float fade = 1 - ease(b, life * .45f, life), reach = d * (105 + 60 * s[4]);
            if (b < .22f) {
                p.setShader(new RadialGradient(x, top, reach * 1.2f, Look.mix(color & 0xffffff, color, (1 - b / .22f) * .6f), color & 0xffffff,
                    Shader.TileMode.CLAMP));
                c.drawCircle(x, top, reach * 1.2f, p);
                p.setShader(null);
            }
            // Two balls of sparks, one in the other, each with a tail that gets shorter when it slows down.
            for (int ball = 0; ball < 2; ball++) {
                int rays = ball == 0 ? 72 : 30, tint = ball == 0 ? color : Look.mix(COLORS[(i * 2 + 3) % COLORS.length], -1, .35f);
                float wide = reach * (ball == 0 ? 1 : .52f), old = Math.max(0, b - .16f - .1f * b), sink = 34 * d * b * b, sink2 = 34 * d * old * old;
                float now = wide * (1 - (float) Math.exp(-3.2f * b)), then = wide * (1 - (float) Math.exp(-3.2f * old));
                for (int k = 0; k < rays; k++) {
                    // Even on a ball, seen from the side.
                    double z = 1 - (k + .5) * 2 / rays, ring = Math.sqrt(1 - z * z), o = k * 2.39996 + s[5] * 6;
                    float vx = (float) (Math.cos(o) * ring), vy = (float) (Math.sin(o) * ring);
                    float glow = Look.clamp(fade * (b > .7f ? .55f + .45f * (float) Math.sin(b * 38 + k * 2.4f) : 1), 0, 1);
                    float ex = x + vx * now, ey = top + vy * now + sink, sx = x + vx * then, sy = top + vy * then + sink2;
                    q.setColor(tint);
                    q.setAlpha((int) (62 * glow));
                    q.setStrokeWidth(d * 6);
                    c.drawLine(sx + (ex - sx) * .6f, sy + (ey - sy) * .6f, ex, ey, q);
                    q.setAlpha((int) (190 * glow));
                    q.setStrokeWidth(d * (2 - .5f * b));
                    c.drawLine(sx, sy, ex, ey, q);
                    p.setColor(Look.mix(tint, -1, .7f));
                    p.setAlpha((int) (255 * glow));
                    c.drawCircle(ex, ey, d * (1.7f - .5f * b), p);
                }
            }
        }
    }

    private void lasers(Canvas c, float t, float all) {
        float a = ease(t, 0, .35f) * (1 - ease(t, all - .6f, all)), x = from.centerX(), y = from.centerY();
        night(c, .86f * a);
        if (beams != null && Build.VERSION.SDK_INT >= 33) beams.draw(c, getWidth(), getHeight(), x, y, t, a);
        else {
            float far = (float) Math.hypot(getWidth(), getHeight());
            for (int i = 0; i < 9; i++) {
                float turn = (float) (Math.sin(t * (.8f + i * .13f) + i * 1.7f) * 1.9f + i * .7f);
                float ex = x + (float) Math.cos(turn) * far, ey = y + (float) Math.sin(turn) * far;
                q.setStyle(Paint.Style.STROKE);
                int color = COLORS[i % COLORS.length];
                for (int k = 0; k < 3; k++) {
                    q.setStrokeWidth(d * (k == 0 ? 13 : k == 1 ? 5 : 1.5f));
                    q.setColor(k == 2 ? -1 : color);
                    q.setAlpha((int) (255 * a * (k == 0 ? .16f : k == 1 ? .5f : .95f)));
                    c.drawLine(x, y, ex, ey, q);
                }
            }
        }
        // The message stays readable.
        light(c, a);
    }

    /** The bubble again, over the dark. */
    private void light(Canvas c, float a) {
        View v = lit;
        if (v == null || a <= 0) return;
        c.save();
        c.translate(from.left, from.top);
        if (a < 1) c.saveLayerAlpha(-dp(8), -dp(8), from.width() + dp(8), from.height() + dp(8), (int) (255 * a));
        v.draw(c);
        c.restore();
    }

    static void heart(Path h) {
        h.rewind();
        h.moveTo(0, .92f);
        h.cubicTo(-.5f, .5f, -1.04f, .1f, -1.04f, -.36f);
        h.cubicTo(-1.04f, -.72f, -.77f, -.95f, -.5f, -.95f);
        h.cubicTo(-.27f, -.95f, -.09f, -.82f, 0, -.62f);
        h.cubicTo(.09f, -.82f, .27f, -.95f, .5f, -.95f);
        h.cubicTo(.77f, -.95f, 1.04f, -.72f, 1.04f, -.36f);
        h.cubicTo(1.04f, .1f, .5f, .5f, 0, .92f);
        h.close();
    }

    private void heart(Canvas c, float t, float all) {
        float w = getWidth(), h = getHeight(), full = Math.min(w, h) * .3f;
        float x0 = from.centerX(), y0 = from.top, grow = Look.clamp(t / 1.05f, 0, 1);
        // It swings a little past its size.
        float s = (float) (1 - Math.exp(-6.2f * grow) * Math.cos(9.2f * grow));
        for (float beat : new float[] {1.35f, 1.62f, 2.15f}) {
            float a = t - beat;
            if (a > 0) s += .13f * (float) (Math.exp(-6.5f * a) * Math.sin(17 * a));
        }
        float go = ease(t, all - .55f, all), u = ease(t, 0, .8f), x = x0 + (w / 2 - x0) * u, y = y0 + (h * .4f - y0) * u;
        float size = Math.max(.001f, full * s * (1 + go * .5f)), a = 1 - go;
        c.save();
        c.translate(x, y);
        c.scale(size, size);
        heart(path);
        q.setStyle(Paint.Style.FILL);
        // A soft light around it
        q.setShader(new RadialGradient(0, 0, 1.7f, Look.mix(0x00e0705f, 0xffe0705f, .4f * a), 0x00e0705f, Shader.TileMode.CLAMP));
        c.drawCircle(0, 0, 1.7f, q);
        q.setShader(new RadialGradient(-.38f, -.52f, 2, new int[] {0xfff4a596, 0xffe0604f, 0xffa92f2b}, new float[] {0, .42f, 1}, Shader.TileMode.CLAMP));
        q.setAlpha((int) (255 * a));
        c.drawPath(path, q);
        q.setShader(null);
        q.setColor(-1);
        q.setAlpha((int) (105 * a));
        c.rotate(-38);
        r.set(-.42f, -.98f, .05f, -.76f);
        c.drawOval(r, q);
        c.restore();
        // Small ones come out of it with each beat.
        for (int i = 0; i < 16; i++) {
            float b = t - (i < 8 ? 1.35f : 2.15f), one = i * 2.39996f;
            if (b < 0 || b > 1.3f) continue;
            float f = out(b / 1.3f), k = d * (9 + 5 * (i % 3)) * (1 - ease(b, .7f, 1.3f));
            c.save();
            c.translate(x + (float) Math.cos(one) * full * (1 + f * .75f), y + (float) Math.sin(one) * full * (1 + f * .75f) - d * 50 * f);
            c.scale(k, k);
            heart(path);
            q.setColor(COLORS[5]);
            q.setAlpha((int) (225 * (1 - f * f)));
            c.drawPath(path, q);
            c.restore();
        }
    }

    private void echo(Canvas c, float t, float all) {
        if (echo == null) return;
        float w = getWidth(), h = getHeight();
        for (int i = things.length - 1; i >= 0; i--) {
            float[] s = things[i];
            float a = t - s[0] * .95f;
            if (a < 0) continue;
            float near = .34f + .62f * s[3], far = out(a / 1.15f), x = from.centerX() + (w * (s[1] * 1.2f - .1f) - from.centerX()) * far;
            float y = from.centerY() + (h * (s[2] * 1.1f - .05f) - from.centerY()) * far + (float) Math.sin(t * 2 + s[4] * 6) * d * 4;
            float gone = ease(t, all - .75f + s[5] * .3f, all - .3f + s[5] * .3f), k = near * (.5f + .5f * far) * (1 - .4f * gone);
            p.setAlpha((int) (255 * Look.clamp(a * 7, 0, 1) * (1 - gone)));
            p.setFilterBitmap(true);
            c.save();
            c.translate(x, y);
            c.rotate((s[6] - .5f) * 26 * far);
            c.scale(k, k);
            c.drawBitmap(echo, -echo.getWidth() / 2f, -echo.getHeight() / 2f, p);
            c.restore();
        }
        p.setAlpha(255);
    }

    private void spotlight(Canvas c, float t, float all) {
        float w = getWidth(), h = getHeight(), a = ease(t, 0, .4f) * (1 - ease(t, all - .6f, all)), u = ease(t, .25f, 1.25f);
        // The light looks for the message and finds it.
        float swing = (1 - u) * (float) Math.sin(t * 4.2f + .7f), x = from.centerX() + swing * w * .5f, y = from.centerY() - (1 - u) * h * .1f;
        float rx = Math.min(w * .8f, from.width() * .62f + d * 44), ry = Math.min(h * .4f, from.height() * .62f + d * 40);
        rx *= .75f + .25f * u;
        c.saveLayer(0, 0, w, h, null);
        night(c, .84f * a);
        float lampX = w * .5f, lampY = -d * 60;
        path.rewind();
        path.moveTo(lampX - d * 9, lampY);
        path.lineTo(lampX + d * 9, lampY);
        path.lineTo(x + rx * .97f, y);
        path.lineTo(x - rx * .97f, y);
        path.close();
        hole.setShader(new LinearGradient(lampX, 0, x, y, 0x55ffffff, 0x18ffffff, Shader.TileMode.CLAMP));
        c.drawPath(path, hole);
        c.translate(x, y);
        c.scale(rx, ry);
        hole.setShader(new RadialGradient(0, 0, 1, new int[] {-1, -1, 0x00ffffff}, new float[] {0, .8f, 1}, Shader.TileMode.CLAMP));
        c.drawCircle(0, 0, 1, hole);
        c.restore();
    }

    /** The beams are worked out for each dot by the graphics chip, where Android lets an app do that. */
    @android.annotation.TargetApi(33) private static final class Beams {
        private final RuntimeShader s = new RuntimeShader("""
            uniform float2 from;
            uniform float t;
            uniform float a;
            uniform float d;
            half3 hue(float x) { return half3(0.55 + 0.45 * cos(6.2832 * (float3(x) + float3(0.0, 0.33, 0.67)))); }
            half4 main(float2 at) {
                float2 p = at - from;
                float far = length(p);
                half3 sum = half3(0);
                for (int i = 0; i < 11; i++) {
                    float k = float(i);
                    float turn = k * 0.5712 + sin(t * (0.7 + 0.09 * k) + k * 1.9) * 0.9 + t * 0.35;
                    float2 way = float2(cos(turn), sin(turn));
                    float on = step(0.0, dot(p, way));
                    float off = abs(p.x * way.y - p.y * way.x) / d;
                    float beam = 0.9 * exp(-off * off * 0.6) + 0.34 / (1.0 + off * off * 0.09) * exp(-far / (d * 520.0));
                    float blink = 0.72 + 0.28 * sin(t * 9.0 + k * 2.0);
                    half3 c = hue(0.36 + k * 0.081 + t * 0.05);
                    sum += on * blink * beam * mix(c, half3(1), half(0.8 * exp(-off * off * 1.6)));
                }
                sum += hue(0.42 + t * 0.05) * exp(-far / (d * 60.0)) * 0.5;
                sum = min(sum, half3(1)) * a;
                return half4(sum, max(sum.r, max(sum.g, sum.b)));
            }
            """);
        private final Paint p = new Paint();

        void draw(Canvas c, float w, float h, float x, float y, float t, float a) {
            s.setFloatUniform("from", x, y);
            s.setFloatUniform("t", t);
            s.setFloatUniform("a", a);
            s.setFloatUniform("d", android.content.res.Resources.getSystem().getDisplayMetrics().density);
            p.setShader(s);
            c.drawRect(0, 0, w, h, p);
        }
    }
}
