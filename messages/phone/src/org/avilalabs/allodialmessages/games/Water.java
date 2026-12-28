package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.RuntimeShader;
import android.graphics.Shader;
import android.os.Build;

/** Calm water. It moves where the phone can work it out while drawing (Android 13 and newer), and lies still elsewhere. */
final class Water {
    // Six waves, each bent a little by those before it, and the light on their slopes.
    private static final String CODE = """
        uniform float2 from;
        uniform float one;
        uniform float t;
        uniform float4 deep;
        uniform float4 light;
        uniform float shine;
        half4 main(float2 p) {
            float2 q = (p - from) / one;
            float2 g = float2(0);
            float f = .038, a = 1;
            for (int i = 0; i < 6; i++) {
                float n = float(i) * 2.1 + .5;
                float2 d = float2(cos(n), sin(n));
                g += d * cos(dot(q + g * 7, d) * f + t * (.55 + .2 * float(i)) + n) * a;
                f *= 1.62;
                a *= .80;
            }
            float s = dot(g, float2(-.6, -.8));
            float l = smoothstep(-1.9, 2.1, s);
            float k = pow(clamp(s * .42, 0, 1), 5) * shine;
            return half4(half3(mix(deep.rgb, light.rgb, l) + k), 1);
        }
        """;
    private final int deep, light;
    private final float d, shine;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private Object moving;

    Water(boolean dark, float d) {
        this.d = d;
        deep = dark ? 0xff10303b : 0xff3f8492;
        light = dark ? 0xff1e4e5b : 0xff74b1b8;
        shine = dark ? .16f : .30f;
    }

    void draw(Canvas c, RectF r, float round, float t) {
        if (Build.VERSION.SDK_INT >= 33 && t > 0 && c.isHardwareAccelerated()) {
            RuntimeShader s = moving == null ? new RuntimeShader(CODE) : (RuntimeShader) moving;
            moving = s;
            s.setFloatUniform("from", r.left, r.top);
            s.setFloatUniform("one", d);
            s.setFloatUniform("t", t);
            s.setFloatUniform("deep", Color.red(deep) / 255f, Color.green(deep) / 255f, Color.blue(deep) / 255f, 1);
            s.setFloatUniform("light", Color.red(light) / 255f, Color.green(light) / 255f, Color.blue(light) / 255f, 1);
            s.setFloatUniform("shine", shine);
            p.setShader(s);
        } else {
            BitmapShader s = new BitmapShader(still(), Shader.TileMode.MIRROR, Shader.TileMode.MIRROR);
            Matrix m = new Matrix();
            m.setScale(d * 1.5f, d * 1.5f);
            m.postTranslate(r.left, r.top);
            s.setLocalMatrix(m);
            p.setShader(s);
        }
        c.drawRoundRect(r, round, round, p);
        p.setShader(null);
    }

    /** The same at one moment. */
    private Bitmap still() {
        return Stuff.kept("water" + deep, () -> {
            int n = 270;
            int[] px = new int[n * n];
            for (int y = 0; y < n; y++)
                for (int x = 0; x < n; x++) {
                    float u = x * 1.5f, v = y * 1.5f, gx = 0, gy = 0, f = .038f, a = 1;
                    for (int i = 0; i < 6; i++) {
                        float w = i * 2.1f + .5f, dx = (float) Math.cos(w), dy = (float) Math.sin(w);
                        float h = (float) Math.cos(((u + gx * 7) * dx + (v + gy * 7) * dy) * f + 9 * (.55f + .2f * i) + w) * a;
                        gx += dx * h;
                        gy += dy * h;
                        f *= 1.62f;
                        a *= .80f;
                    }
                    float s = -.6f * gx - .8f * gy, l = GameView.smooth((s + 1.9f) / 4);
                    float k = (float) Math.pow(GameView.clamp(s * .42f, 0, 1), 5) * shine;
                    px[y * n + x] = Stuff.shade(Stuff.blend(deep, light, l), k);
                }
            return Stuff.of(px, n, n);
        });
    }
}
