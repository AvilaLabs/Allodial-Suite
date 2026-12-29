package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.text.TextPaint;
import android.view.View;

/** One picture, or several in a grid. */
final class Photos extends View {
    static final int MOST = 4;
    private final MainActivity on;
    private final Ink ink;
    private final int talk;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG), veil = new Paint();
    private final TextPaint words;
    private final Path path = new Path();
    private final Bitmap[] got = new Bitmap[MOST];
    private final boolean[] broken = new boolean[MOST];
    private final String[] wants = new String[MOST];
    private final RectF[] cells = {new RectF(), new RectF(), new RectF(), new RectF()};
    private final Matrix m = new Matrix();
    private Unit u;
    private int most;
    /** How much of the bubble is below, where the words stand. */
    int more;
    private boolean with;
    /** The one that is shown large at the moment, so its place here is empty. */
    private int away = -1;

    Photos(Line line, Ink ink, int talk) {
        super(line.getContext());
        on = line.on;
        this.ink = ink;
        this.talk = talk;
        words = Ink.pen(on, 13, ink.ink, 550);
        words.setTextAlign(Paint.Align.CENTER);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void set(Unit u, int most) {
        this.u = u;
        this.most = most;
        for (int i = 0; i < MOST; i++) {
            if (i >= u.notes.length) {
                got[i] = null;
                wants[i] = null;
                continue;
            }
            Note n = u.notes[i];
            String want = n.id + n.e.optBoolean("whole");
            if (want.equals(wants[i])) continue;
            if (wants[i] == null || !wants[i].startsWith(n.id)) got[i] = null;
            wants[i] = want;
            int k = i;
            Pictures.load(on, talk, n.id, n.e.optBoolean("whole"), n.e.optBoolean("video"), u.notes.length == 1 ? 900 : 600, b -> {
                if (!want.equals(wants[k])) return;
                broken[k] = b == null;
                if (b != null) got[k] = b;
                invalidate();
            });
        }
        requestLayout();
        invalidate();
    }

    /** Words need some room beside each other, also under a narrow picture. */
    void with(boolean words) { with = words; }

    void away(int i) {
        away = i;
        invalidate();
    }

    int count() { return Math.min(MOST, u.notes.length); }

    RectF cell(int i) { return cells[Math.min(i, count() - 1)]; }

    Bitmap bitmap(int i) { return i < MOST ? got[i] : null; }

    int at(float x, float y) {
        for (int i = 0; i < count(); i++) if (cells[i].contains(x, y)) return i;
        return 0;
    }

    @Override protected void onMeasure(int a, int b) {
        float w = Math.min(most, 252 * ink.d), h, gap = 2.5f * ink.d;
        int n = count();
        if (n == 1) {
            float x = u.n.e.optInt("x"), y = u.n.e.optInt("y"), f = y / Math.max(1, x);
            if (f > 1.25f) w = Math.max((with ? 216 : 150) * ink.d, Math.min(w, 330 * ink.d / f));
            h = Look.clamp(w * f, 96 * ink.d, 330 * ink.d);
            cells[0].set(0, 0, w, h);
        } else if (n == 2) {
            h = w * .62f;
            cells[0].set(0, 0, (w - gap) / 2, h);
            cells[1].set((w + gap) / 2, 0, w, h);
        } else if (n == 3) {
            h = w * .8f;
            float x = w * .62f;
            cells[0].set(0, 0, x, h);
            cells[1].set(x + gap, 0, w, (h - gap) / 2);
            cells[2].set(x + gap, (h + gap) / 2, w, h);
        } else {
            h = w;
            float x = (w - gap) / 2;
            cells[0].set(0, 0, x, x);
            cells[1].set(x + gap, 0, w, x);
            cells[2].set(0, x + gap, x, w);
            cells[3].set(x + gap, x + gap, w, w);
        }
        setMeasuredDimension(Math.round(w), Math.round(h));
    }

    @Override protected void onDraw(Canvas c) {
        ink.shape(path, new RectF(0, 0, getWidth(), getHeight() + more), u.n.mine, u.above, u.below, 0);
        c.save();
        c.clipPath(path);
        c.drawColor(ink.on);
        for (int i = 0; i < count(); i++) {
            RectF r = cells[i];
            Bitmap b = got[i];
            if (i == away) continue;
            if (b != null) fill(c, b, r);
            boolean rest = i == MOST - 1 && u.notes.length > MOST;
            String say = broken[i] ? "Can't be shown" : rest ? "+" + (u.notes.length - MOST + 1) : u.notes[i].e.optBoolean("whole") ? null
                : u.notes[i].coming() || u.n.mine ? u.n.mine ? "Sending" : "On its way" : "Tap to download";
            if (u.notes[i].e.optBoolean("video") && !rest && say == null) play(c, r, Pictures.LONG.get(u.notes[i].id));
            if (rest) {
                veil.setColor(0x88000000);
                c.drawRect(r, veil);
                words.setColor(-1);
                words.setTextSize(24 * ink.d);
                c.drawText(say, r.centerX(), r.centerY() + 8 * ink.d, words);
            } else if (say != null) {
                words.setTextSize(ink.small.getTextSize());
                float w = words.measureText(say) / 2 + 11 * ink.d, h = words.getTextSize();
                ink.fill.setColor(ink.main);
                c.drawRoundRect(r.centerX() - w, r.centerY() - h, r.centerX() + w, r.centerY() + h, h, h, ink.fill);
                words.setColor(ink.ink);
                c.drawText(say, r.centerX(), r.centerY() + h * .36f, words);
            }
        }
        c.restore();
    }

    /** What says that it moves, and for how long. */
    private void play(Canvas c, RectF r, Long ms) {
        float d = ink.d, x = r.centerX(), y = r.centerY(), h = Math.min(24 * d, r.width() * .18f);
        ink.fill.setColor(0x8c000000);
        c.drawCircle(x, y, h, ink.fill);
        if (go == null) go = Look.icon(on, R.drawable.i_play, -1);
        int k = Math.round(h * .62f);
        go.setBounds(Math.round(x) - k, Math.round(y) - k, Math.round(x) + k, Math.round(y) + k);
        go.draw(c);
        if (ms == null || ms == 0) return;
        String t = Voice.time(ms);
        words.setTextSize(12.5f * d);
        words.setColor(-1);
        float w = words.measureText(t) / 2 + 7 * d, tx = r.right - w - 8 * d, ty = r.bottom - 19 * d;
        c.drawRoundRect(tx - w, ty - 10 * d, tx + w, ty + 10 * d, 10 * d, 10 * d, ink.fill);
        c.drawText(t, tx, ty + 4.5f * d, words);
    }

    private android.graphics.drawable.Drawable go;

    private void fill(Canvas c, Bitmap b, RectF r) {
        float f = Math.max(r.width() / b.getWidth(), r.height() / b.getHeight());
        m.setScale(f, f);
        m.postTranslate(r.centerX() - b.getWidth() * f / 2, r.centerY() - b.getHeight() * f / 2);
        c.save();
        c.clipRect(r);
        c.drawBitmap(b, m, paint);
        c.restore();
    }

    /** Where a picture is on the screen, for the moment when it becomes large. */
    Rect place(int i) {
        int[] at = new int[2];
        getLocationInWindow(at);
        Rect r = new Rect();
        cell(i).round(r);
        r.offset(at[0], at[1]);
        return r;
    }
}
