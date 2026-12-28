package org.avilalabs.allodialmessages;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.View;
import java.util.Random;

/** What flies over the whole conversation. Touches go through it, and it is over in a few seconds. */
final class Sky extends View {
    private static final int[] COLORS = {0xff11604f, 0xff63c2a8, 0xffe0b13c, 0xff5a7fb8, 0xffb7c4bd, 0xffd8685a};
    private final MainActivity on;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float[][] things = new float[90][5];
    private final Random random = new Random();
    private ValueAnimator flying;
    private int kind;
    private float time;

    Sky(MainActivity on) {
        super(on);
        this.on = on;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void go(int kind) {
        if (flying != null) flying.cancel();
        this.kind = kind;
        for (float[] t : things) for (int i = 0; i < t.length; i++) t[i] = random.nextFloat();
        flying = ValueAnimator.ofFloat(0, 1);
        flying.setDuration(kind == Talk.BALLOONS ? 3600 : 2600);
        flying.setInterpolator(null);
        flying.addUpdateListener(a -> {
            time = (float) a.getAnimatedValue();
            invalidate();
        });
        flying.start();
    }

    @Override protected void onDraw(Canvas c) {
        if (flying == null || !flying.isRunning()) return;
        float w = getWidth(), h = getHeight(), d = Look.dp(on, 1);
        boolean balloons = kind == Talk.BALLOONS;
        for (int i = 0; i < (balloons ? 14 : things.length); i++) {
            float[] t = things[i];
            paint.setColor(COLORS[i % COLORS.length]);
            if (balloons) {
                float r = d * (26 + 16 * t[1]), x = w * (.08f + .84f * t[0]) + (float) Math.sin(time * 7 + t[2] * 6) * d * 12;
                float y = h + r * 2 - (h + r * 6) * Math.min(1.2f, time * (1 + t[3] * .5f));
                paint.setAlpha(225);
                c.drawOval(x - r, y - r * 1.18f, x + r, y + r * 1.18f, paint);
                paint.setStrokeWidth(d);
                c.drawLine(x, y + r * 1.18f, x + (float) Math.sin(time * 9 + i) * d * 5, y + r * 2.9f, paint);
                paint.setColor(0x55ffffff);
                c.drawCircle(x - r * .35f, y - r * .45f, r * .2f, paint);
            } else {
                float y = -d * 20 + (h + d * 60) * (time * (1.1f + t[1] * .9f) - t[2] * .35f);
                float x = w * t[0] + (float) Math.sin(time * 9 + t[3] * 6) * d * 16;
                paint.setAlpha((int) (255 * Math.min(1, (1 - time) * 4)));
                c.save();
                c.rotate(time * 720 * (t[4] - .5f) + 360 * t[3], x, y);
                float turn = Math.abs((float) Math.cos(time * 12 + t[2] * 6));
                c.drawRect(x - d * 4, y - d * 7 * turn, x + d * 4, y + d * 7 * turn, paint);
                c.restore();
            }
        }
    }

    /** Lies over a hidden message until it is tapped. */
    static final class Dust extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Random random = new Random();
        private final MainActivity on;
        private final boolean mine;

        Dust(MainActivity on, boolean mine) {
            super(on);
            this.on = on;
            this.mine = mine;
            setBackground(Line.shape(on, mine));
            setContentDescription("A hidden message. Tap to show it");
        }

        @Override protected void onMeasure(int w, int h) {
            // As large as the message under it.
            View b = ((android.view.ViewGroup) getParent()).getChildAt(0);
            setMeasuredDimension(b.getMeasuredWidth(), b.getMeasuredHeight());
        }

        @Override protected void onDraw(Canvas c) {
            paint.setColor(on.getColor(mine ? R.color.on_accent : R.color.dim));
            float d = Look.dp(on, 1);
            int count = (int) Math.min(900, getWidth() * getHeight() / (d * d * 22));
            for (int i = 0; i < count; i++) {
                paint.setAlpha(60 + random.nextInt(170));
                c.drawCircle(random.nextFloat() * getWidth(), random.nextFloat() * getHeight(), d * (.5f + random.nextFloat() * .8f), paint);
            }
            if (Look.moves()) postInvalidateDelayed(90);
        }
    }
}
