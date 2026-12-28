package org.avilalabs.allodialmessages;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.MotionEvent;
import android.view.View;
import android.view.animation.BounceInterpolator;
import java.util.function.IntConsumer;
import org.json.JSONArray;
import org.json.JSONObject;

/** Four in a row. Mine are green and theirs are dark. */
final class Board extends View {
    private final MainActivity on;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private int[] columns = {};
    private boolean first, turn;
    private JSONArray line;
    private float fall = 1;
    private ValueAnimator moving;
    private IntConsumer play;

    Board(MainActivity on) {
        super(on);
        this.on = on;
    }

    void set(JSONObject e, IntConsumer play) {
        this.play = play;
        JSONArray m = e.optJSONArray("moves");
        int before = columns.length, count = m == null ? 0 : m.length();
        boolean fresh = getWidth() > 0 && count > before;
        columns = new int[count];
        for (int i = 0; i < count; i++) columns[i] = Integer.parseInt(m.optString(i));
        first = e.optBoolean("first");
        turn = e.optBoolean("turn");
        line = e.optJSONArray("line");
        if (moving != null) moving.cancel();
        fall = 1;
        if (fresh && Look.moves()) {
            moving = ValueAnimator.ofFloat(0, 1);
            moving.setDuration(320);
            moving.setInterpolator(new BounceInterpolator());
            moving.addUpdateListener(a -> {
                fall = (float) a.getAnimatedValue();
                invalidate();
            });
            moving.start();
        }
        setContentDescription(say());
        invalidate();
    }

    private String say() {
        StringBuilder s = new StringBuilder("Four in a row, from the left.");
        for (int c = 0; c < 7; c++) {
            s.append(" Column ").append(c + 1).append(":");
            int n = 0;
            for (int i = 0; i < columns.length; i++)
                if (columns[i] == c) {
                    s.append((i % 2 == 0) == first ? " you" : " they");
                    n++;
                }
            if (n == 0) s.append(" empty");
            s.append(".");
        }
        return s.toString();
    }

    @Override protected void onDraw(Canvas c) {
        float one = Math.min(getWidth() / 7f, getHeight() / 6f), r = one * .41f;
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(on.getColor(R.color.on));
        for (int y = 0; y < 6; y++)
            for (int x = 0; x < 7; x++) c.drawCircle((x + .5f) * one, (y + .5f) * one, r, paint);
        int[] high = new int[7];
        for (int i = 0; i < columns.length; i++) {
            int x = columns[i], row = high[x]++;
            float y = (5 - row + .5f) * one;
            if (i == columns.length - 1) y = -one / 2 + (y + one / 2) * fall;
            paint.setColor(on.getColor((i % 2 == 0) == first ? R.color.accent : R.color.ink));
            c.drawCircle((x + .5f) * one, y, r, paint);
        }
        if (line == null || fall < 1) return;
        paint.setColor(on.getColor(R.color.main));
        for (int i = 0; i < line.length(); i++) {
            int at = Integer.parseInt(line.optString(i));
            c.drawCircle((at % 7 + .5f) * one, (5 - at / 7 + .5f) * one, r * .35f, paint);
        }
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn) return super.onTouchEvent(m);
        if (m.getAction() == MotionEvent.ACTION_UP) {
            float one = Math.min(getWidth() / 7f, getHeight() / 6f);
            int c = (int) (m.getX() / one);
            if (c >= 0 && c < 7) {
                performClick();
                play.accept(c);
            }
        }
        return true;
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }
}
