package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import java.util.Arrays;
import org.json.JSONObject;

/** Five in a row on fifteen lines, with stones on pale wood. */
final class FiveView extends GameView {
    private static final int N = 15, NONE = -1;
    private int[] moves = {}, line = {};
    private boolean first;
    private float one, side;
    private Bitmap board;
    private Bitmap[] looks;
    private int put = NONE, over = NONE, sent = NONE;
    private float time, glow;

    FiveView(MainActivity on) { super(on); }

    @Override float high() { return 1; }

    @Override void fit(float w, float h) {
        one = w / (N + .35f);
        side = (w - one * (N - 1)) / 2;
        looks = new Bitmap[] {Stuff.stone(Math.round(one * .94f), 0xff33373a, .7f), Stuff.stone(Math.round(one * .94f), 0xfff4efe5, .5f)};
        board = Stuff.kept("five" + w + dark + live, () -> {
            int s = (int) w;
            Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(b);
            Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            Path r = new Path();
            float round = live ? 12 * d : 0;
            r.addRoundRect(0, 0, s, s, round, round, Path.Direction.CW);
            c.clipPath(r);
            c.drawBitmap(Stuff.wood(s, s, dark ? 0xff6f6555 : 0xffe2cfa8, 41, d), null, new RectF(0, 0, s, s), q);
            q.setColor(dark ? 0x8c14120f : 0x8c4a3f2b);
            float t = Math.max(1, d * .8f);
            for (int i = 0; i < N; i++) {
                float a = side + i * one;
                c.drawRect(a - t / 2, side, a + t / 2, s - side, q);
                c.drawRect(side, a - t / 2, s - side, a + t / 2, q);
            }
            for (int i : new int[] {48, 56, 112, 168, 176}) c.drawCircle(side + i % N * one, side + i / N * one, one * .11f, q);
            q.setShader(Stuff.lamp(s, s, dark ? .08f : .22f, dark ? .3f : .12f));
            c.drawRect(0, 0, s, s, q);
            return b;
        });
    }

    private void read(JSONObject v, boolean first) {
        moves = Games.numbers(v.optString("moves"));
        line = Games.numbers(v.optString("line"));
        this.first = first;
        put = NONE;
    }

    @Override void rest() {
        read(v, mine());
        sent = NONE;
        if (line.length == 0) glow = 0;
        else if (!live) glow = 1;
    }

    @Override boolean shown(Step s) { return s.mine && sent == s.move[0]; }

    @Override void go(Step s) {
        read(s.before, s.first);
        line = new int[0];
        glow = 0;
        play(s.move[0]);
    }

    private void play(int at) {
        put = at;
        time = 0;
        wake();
    }

    @Override boolean tick(float dt) {
        boolean more = false;
        if (put != NONE) {
            time += dt / .15f;
            if (time >= 1) {
                sound(Tones.STONE, .85f, .96f + .08f * (put % 5) / 5);
                feel(false);
                moves = Arrays.copyOf(moves, moves.length + 1);
                moves[moves.length - 1] = put;
                put = NONE;
                ended();
            }
            more = true;
        }
        if (line.length > 0 && glow < 1) {
            glow = Look.moves() ? Math.min(1, glow + dt / .8f) : 1;
            more = true;
        }
        return more;
    }

    private float x(int i) { return side + i % N * one; }

    private float y(int i) { return side + i / N * one; }

    private void stone(Canvas c, int who, float x, float y, float up, float seen) {
        float s = looks[0].getWidth() / 2f * (1 + .3f * up);
        Stuff.shadow(c, x + one * (.07f + .3f * up), y + one * (.11f + .4f * up), s * 1.25f, s * 1.25f, .6f * seen);
        p.setColor(-1);
        p.setAlpha((int) (255 * seen));
        c.drawBitmap(looks[who], null, new RectF(x - s, y - s - one * .3f * up, x + s, y + s - one * .3f * up), p);
        p.setAlpha(255);
    }

    @Override void paint(Canvas c) {
        if (board == null) return;
        c.drawBitmap(board, 0, 0, null);
        if (over != NONE && turn()) {
            p.setColor(Stuff.clear(color(R.color.accent), .75f));
            c.drawRect(x(over) - d, side, x(over) + d, getWidth() - side, p);
            c.drawRect(side, y(over) - d, getWidth() - side, y(over) + d, p);
        }
        for (int i = 0; i < moves.length; i++) stone(c, i % 2, x(moves[i]), y(moves[i]), 0, 1);
        if (moves.length > 0 && line.length == 0 && put == NONE) {
            int l = moves[moves.length - 1];
            p.setColor(0xffe0483c);
            c.drawCircle(x(l), y(l), one * .1f, p);
        }
        if (put != NONE) stone(c, moves.length % 2, x(put), y(put), 1 - time * time, 1);
        if (over != NONE && turn() && !Arrays.stream(moves).anyMatch(m -> m == over)) stone(c, mine() ? 0 : 1, x(over), y(over), .35f, .85f);
        for (int i = 0; i < line.length; i++) {
            float t = out(glow * 2 - i * .2f);
            if (t <= 0) continue;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2.2f * d);
            p.setColor(Stuff.clear(FourView.mine(true), t));
            c.drawCircle(x(line[i]), y(line[i]), one * mix(.2f, .5f, t), p);
            p.setStyle(Paint.Style.FILL);
        }
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (!turn() || put != NONE || sent != NONE) return super.onTouchEvent(m);
        // The stone is a little above the finger, so that it can be seen.
        float lift = m.getActionMasked() == MotionEvent.ACTION_DOWN ? 0 : held ? one * 1.5f : 0;
        int a = Math.round((m.getX() - side) / one), b = Math.round((m.getY() - lift - side) / one);
        boolean in = a >= 0 && b >= 0 && a < N && b < N;
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                if (m.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    getParent().requestDisallowInterceptTouchEvent(true);
                    held = false;
                    dx = m.getX();
                    dy = m.getY();
                } else if (Math.hypot(m.getX() - dx, m.getY() - dy) > one * .6f) {
                    held = true;
                }
                int s = in ? b * N + a : NONE;
                if (s != over && s != NONE) feel(false);
                over = s;
            }
            case MotionEvent.ACTION_UP -> {
                int s = over;
                over = NONE;
                if (s != NONE && Arrays.stream(moves).noneMatch(x -> x == s)) {
                    performClick();
                    sent = s;
                    first = mine();
                    play(s);
                    out.accept(Games.hex(s));
                }
            }
            default -> over = NONE;
        }
        wake();
        return true;
    }

    private boolean held;
    private float dx, dy;

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override String say() {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < moves.length; i++)
            s.append(i % 2 == 0 == first ? "you " : "they ").append((char) ('a' + moves[i] % N)).append(N - moves[i] / N).append(", ");
        return s.isEmpty() ? "The board is empty." : s.toString();
    }
}
