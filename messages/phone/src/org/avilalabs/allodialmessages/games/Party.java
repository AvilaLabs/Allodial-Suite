package org.avilalabs.allodialmessages;

import android.graphics.Camera;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.view.View;
import java.util.Random;

/** Paper that is thrown up from both sides and comes down slowly. Touches go through it. */
final class Party extends View {
    private static final int COUNT = 120;
    private final int[] colors;
    private final float[] x = new float[COUNT], y = new float[COUNT], vx = new float[COUNT], vy = new float[COUNT], turn = new float[COUNT],
        spin = new float[COUNT], tilt = new float[COUNT], size = new float[COUNT];
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Camera camera = new Camera();
    private final Matrix m = new Matrix();
    private final Random r = new Random();
    private final float d;
    private long last;
    private float age = -1;

    Party(MainActivity on) {
        super(on);
        d = on.getResources().getDisplayMetrics().density;
        boolean light = on.getResources().getBoolean(R.bool.light);
        colors = light ? new int[] {0xff11604f, 0xff2f8a72, 0xff9cc9ba, 0xffe3c878, 0xffd9d9d4, 0xff0d0d0d}
            : new int[] {0xff63c2a8, 0xff2f8a72, 0xffb9e0d4, 0xffe3c878, 0xffececec, 0xff6f7774};
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void go() {
        if (!Look.moves() || getWidth() == 0) return;
        float w = getWidth(), h = getHeight();
        for (int i = 0; i < COUNT; i++) {
            boolean left = i % 2 == 0;
            x[i] = left ? -d * 8 : w + d * 8;
            y[i] = h * (.62f + r.nextFloat() * .1f);
            float a = (float) Math.toRadians(52 + r.nextFloat() * 30), fast = h * (1.0f + r.nextFloat() * 1.25f);
            vx[i] = (left ? 1 : -1) * (float) Math.cos(a) * fast * .8f;
            vy[i] = -(float) Math.sin(a) * fast;
            turn[i] = r.nextFloat() * 360;
            spin[i] = (r.nextFloat() - .5f) * 900;
            tilt[i] = r.nextFloat() * 360;
            size[i] = d * (4 + r.nextFloat() * 4);
        }
        age = 0;
        last = System.nanoTime();
        invalidate();
    }

    void stop() {
        if (age < 0) return;
        animate().alpha(0).setDuration(160).withEndAction(() -> {
            age = -1;
            setAlpha(1);
            invalidate();
        });
    }

    @Override protected void onDraw(Canvas c) {
        if (age < 0) return;
        long now = System.nanoTime();
        float dt = Math.min(.04f, (now - last) / 1e9f), g = getHeight() * 1.5f;
        last = now;
        age += dt;
        boolean any = false;
        for (int i = 0; i < COUNT; i++) {
            // Paper is light: the air stops it soon, and then it sways.
            float drag = 2.3f, sway = (float) Math.sin(age * 3 + i) * d * 38;
            vx[i] += (sway - vx[i]) * drag * dt;
            vy[i] += (g - vy[i] * 5.2f * (vy[i] > 0 ? 1 : .42f)) * dt;
            x[i] += vx[i] * dt;
            y[i] += vy[i] * dt;
            turn[i] += spin[i] * dt * .4f;
            tilt[i] += Math.abs(spin[i]) * dt;
            if (y[i] > getHeight() + d * 20) continue;
            any = true;
            float cos = (float) Math.cos(Math.toRadians(tilt[i]));
            int color = colors[i % colors.length];
            p.setColor(Stuff.shade(color, cos * .16f));
            p.setAlpha((int) (255 * Math.min(1, (6 - age))));
            camera.save();
            camera.rotateX(tilt[i]);
            camera.rotateZ(turn[i]);
            camera.getMatrix(m);
            camera.restore();
            c.save();
            c.translate(x[i], y[i]);
            c.concat(m);
            if (i % 5 == 0) c.drawCircle(0, 0, size[i] * .8f, p);
            else c.drawRoundRect(-size[i] * .62f, -size[i], size[i] * .62f, size[i], d, d, p);
            c.restore();
        }
        if (any && age < 6) postInvalidateOnAnimation();
        else age = -1;
    }
}
