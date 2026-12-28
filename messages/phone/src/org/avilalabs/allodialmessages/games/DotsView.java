package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import java.util.Arrays;
import org.json.JSONObject;

/** Dots and boxes, with a pencil on paper. */
final class DotsView extends GameView {
    private static final int N = 5, NONE = -1;
    /** Who drew each line and who has each box: 0 nobody, 1 whoever began, 2 the other. */
    private int[] lines = new int[60], boxes = new int[25];
    private final float[] filled = new float[25];
    private float one, side, top;
    private Bitmap paper;
    private int put = NONE, over = NONE, sent = NONE, last = NONE, who;
    private float time;

    DotsView(MainActivity on) { super(on); }

    @Override float high() { return 1.13f; }

    @Override float cardHigh() { return 1; }

    @Override void fit(float w, float h) {
        top = live ? w * .13f : 0;
        side = w * .11f;
        one = (w - 2 * side) / N;
        paper = Stuff.kept("paper" + (int) w + dark + live, () -> {
            int s = (int) w;
            Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(b);
            Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            Path r = new Path();
            float round = live ? 14 * d : 0;
            r.addRoundRect(0, 0, s, s, round, round, Path.Direction.CW);
            c.clipPath(r);
            c.drawBitmap(Stuff.cloth(s, s, dark ? 0xff2a2c2b : 0xfff3f0e7, .022f), null, new RectF(0, 0, s, s), q);
            // Small squares, as in a school book.
            q.setColor(dark ? 0x12ffffff : 0x1a3a6f8a);
            float g = one / 4;
            for (float x = side % g; x < s; x += g) {
                c.drawRect(x - d * .4f, 0, x + d * .4f, s, q);
                c.drawRect(0, x - d * .4f, s, x + d * .4f, q);
            }
            return b;
        });
    }

    private int ink(int who) { return who == (mine() ? 1 : 2) ? FourView.mine(dark) : dark ? 0xffe9e4d9 : 0xff3a3d42; }

    private void read(JSONObject v) {
        int[] m = Games.numbers(v.optString("moves")), by = Games.numbers(v.optString("by"));
        lines = new int[60];
        for (int i = 0; i < m.length; i++) lines[m[i]] = by[i];
        last = m.length == 0 ? NONE : m[m.length - 1];
        int[] b = Games.numbers(v.optString("boxes"));
        boxes = b.length == 25 ? b : new int[25];
        put = NONE;
    }

    @Override void rest() {
        read(v);
        sent = NONE;
        for (int i = 0; i < 25; i++) filled[i] = boxes[i] > 0 ? 1 : 0;
    }

    @Override boolean shown(Step s) { return s.mine && sent == s.move[0]; }

    @Override void go(Step s) {
        read(s.before);
        for (int i = 0; i < 25; i++) filled[i] = boxes[i] > 0 ? 1 : 0;
        play(s.move[0], s.mine == s.first ? 1 : 2);
    }

    private void play(int l, int who) {
        put = l;
        this.who = who;
        time = 0;
        sound(Tones.PENCIL, .7f, .95f + .1f * (l % 3) / 3);
        wake();
    }

    private static int[] around(int box) {
        int x = box % N, y = box / N;
        return new int[] {y * N + x, (y + 1) * N + x, 30 + y * 6 + x, 30 + y * 6 + x + 1};
    }

    @Override boolean tick(float dt) {
        boolean more = false;
        if (put != NONE) {
            more = true;
            time += dt / .2f;
            if (time >= 1) {
                lines[put] = who;
                last = put;
                put = NONE;
                boolean any = false;
                for (int i = 0; i < 25; i++) {
                    if (boxes[i] > 0 || Arrays.stream(around(i)).anyMatch(l -> lines[l] == 0)) continue;
                    boxes[i] = who;
                    any = true;
                }
                if (any) {
                    sound(Tones.IN, .7f, 1);
                    feel(true);
                } else {
                    feel(false);
                }
                ended();
            }
        }
        for (int i = 0; i < 25; i++) {
            if (boxes[i] == 0 || filled[i] >= 1) continue;
            filled[i] = Math.min(1, filled[i] + dt / .35f);
            more = true;
        }
        return more;
    }

    private float x(int i) { return side + i * one; }

    private float y(int i) { return top + side + i * one; }

    /** A line by hand is never quite straight. */
    private void line(Canvas c, int l, int color, float to, float seen, float wide) {
        boolean lies = l < 30;
        float a = lies ? x(l % N) : x((l - 30) % 6), b = lies ? y(l / N) : y((l - 30) / 6), r = one * .02f;
        float s = ((l * 37) % 11 - 5) / 5f * r, e = ((l * 53) % 13 - 6) / 6f * r;
        Path q = new Path();
        for (int i = 0; i <= 14; i++) {
            float t = i / 14f * to, off = mix(s, e, t) + (float) Math.sin(t * 5 + l) * r * .55f;
            float u = a + (lies ? one * t : off), v = b + (lies ? off : one * t);
            if (i == 0) q.moveTo(u, v);
            else q.lineTo(u, v);
        }
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        for (int n = 0; n < 2; n++) {
            p.setStrokeWidth(one * wide * (n == 0 ? 1 : .55f));
            p.setColor(Stuff.clear(color, (n == 0 ? .55f : .85f) * seen));
            c.drawPath(q, p);
        }
        p.setStyle(Paint.Style.FILL);
    }

    @Override void paint(Canvas c) {
        if (paper == null) return;
        c.drawBitmap(paper, 0, top, null);
        for (int i = 0; i < 25; i++) {
            if (boxes[i] == 0) continue;
            float a = x(i % N), b = y(i / N), t = filled[i], in = one * .07f;
            int color = ink(boxes[i]);
            c.save();
            c.clipRect(a + in, b + in, a + one - in, b + one - in);
            p.setColor(Stuff.clear(color, .16f * t));
            c.drawRect(a, b, a + one, b + one, p);
            // Hatched from one corner to the other.
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(one * .035f);
            p.setColor(Stuff.clear(color, .62f));
            int all = 11;
            for (int n = 0; n < all * t; n++) {
                float o = one * 2 * (n + .5f) / all + ((n * 7 + i) % 5 - 2) * one * .008f, f = clamp(all * t - n, 0, 1);
                c.drawLine(a + o, b, a + o - o * f, b + o * f, p);
            }
            p.setStyle(Paint.Style.FILL);
            c.restore();
        }
        for (int l = 0; l < 60; l++) if (lines[l] > 0) line(c, l, ink(lines[l]), 1, 1, l == last ? .095f : .075f);
        if (put != NONE) line(c, put, ink(who), smooth(time), 1, .095f);
        if (over != NONE && lines[over] == 0) line(c, over, ink(mine() ? 1 : 2), 1, .4f, .1f);
        for (int i = 0; i < 36; i++) {
            p.setColor(dark ? 0xffd9d6cd : 0xff2b2d30);
            c.drawCircle(x(i % 6), y(i / 6), one * .062f, p);
        }
        if (!live) return;
        int[] n = new int[3];
        for (int b : boxes) n[b]++;
        int me = mine() ? 1 : 2;
        p.setTextSize(15 * d);
        for (int s = 0; s < 2; s++) {
            int w = s == 0 ? me : 3 - me;
            float a = s == 0 ? 4 * d : getWidth() / 2f + 4 * d, b = top * .24f, z = top * .36f;
            p.setColor(Stuff.clear(ink(w), .9f));
            c.drawRoundRect(a, b, a + z, b + z, 4 * d, 4 * d, p);
            p.setColor(color(R.color.mid));
            c.drawText((s == 0 ? "You " : "They ") + n[w], a + z * 1.45f, b + z * .5f + 5.2f * d, p);
        }
    }

    private int near(float a, float b) {
        int best = NONE;
        float least = one * .75f;
        for (int l = 0; l < 60; l++) {
            if (lines[l] > 0) continue;
            float u = l < 30 ? x(l % N) + one / 2 : x((l - 30) % 6), w = l < 30 ? y(l / N) : y((l - 30) / 6) + one / 2;
            float far = Math.abs(u - a) * (l < 30 ? .75f : 1.1f) + Math.abs(w - b) * (l < 30 ? 1.1f : .75f);
            if (far < least) {
                least = far;
                best = l;
            }
        }
        return best;
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || put != NONE || sent != NONE) return super.onTouchEvent(m);
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                getParent().requestDisallowInterceptTouchEvent(true);
                int l = near(m.getX(), m.getY());
                if (l != over && l != NONE) feel(false);
                over = l;
            }
            case MotionEvent.ACTION_UP -> {
                int l = over;
                over = NONE;
                if (l != NONE) {
                    performClick();
                    sent = l;
                    play(l, mine() ? 1 : 2);
                    out.accept(Games.hex(l));
                }
            }
            default -> over = NONE;
        }
        wake();
        return true;
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override String say() {
        int[] n = new int[3];
        for (int b : boxes) n[b]++;
        int left = 0;
        for (int l : lines) if (l == 0) left++;
        return "You have " + n[mine() ? 1 : 2] + " boxes, they have " + n[mine() ? 2 : 1] + ". " + left + " lines are left.";
    }
}
