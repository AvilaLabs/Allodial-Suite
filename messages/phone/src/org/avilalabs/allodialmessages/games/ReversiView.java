package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import java.util.Arrays;
import org.json.JSONObject;

/** Reversi on felt. The stones are dark on one side and light on the other, and turn over one after the other. */
final class ReversiView extends Tiles {
    private int[] stones = {}, can = {};
    /** When each stone began to turn over, or less than nothing. */
    private final float[] turns = new float[64];
    private Bitmap[] looks;
    private int last = NONE, put = NONE;
    private float time;
    private boolean sent;

    ReversiView(MainActivity on) { super(on); }

    @Override Bitmap board(int w) {
        Bitmap b = Bitmap.createBitmap(w, w, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        frame(c, q, w);
        c.drawBitmap(Stuff.cloth(w, w, dark ? 0xff1f5145 : 0xff3c8672, .05f), null, new RectF(edge, edge, w - edge, w - edge), q);
        for (int i = 0; i <= 8; i++) {
            float a = edge + i * one;
            for (int n = 0; n < 2; n++) {
                q.setColor(n == 0 ? Stuff.clear(0, .30f) : Stuff.clear(-1, .10f));
                float o = n * d;
                if (i > 0 && i < 8) c.drawRect(a - d * .6f + o, edge, a + d * .4f + o, w - edge, q);
                if (i > 0 && i < 8) c.drawRect(edge, a - d * .6f + o, w - edge, a + d * .4f + o, q);
            }
        }
        q.setColor(Stuff.clear(0, .4f));
        for (int i = 0; i < 4; i++) c.drawCircle(edge + (i % 2 == 0 ? 2 : 6) * one, edge + (i < 2 ? 2 : 6) * one, 3 * d, q);
        light(c, q, w);
        return b;
    }

    @Override void cut(int size) {
        int s = Math.round(size * .84f);
        looks = new Bitmap[] {Stuff.stone(s, 0xff33373a, .7f), Stuff.stone(s, 0xfff1ece1, .5f)};
    }

    private void read(JSONObject v) {
        stones = Games.numbers(v.optString("board"));
        can = Games.numbers(v.optString("can"));
        last = v.optString("last").isEmpty() ? NONE : Integer.parseInt(v.optString("last"));
        Arrays.fill(turns, -1);
        put = NONE;
        time = 0;
    }

    @Override void rest() {
        read(v);
        sent = false;
    }

    @Override boolean shown(Step s) { return s.mine && sent; }

    @Override void go(Step s) {
        read(s.before);
        play(s.move[0], s.mine == s.first ? 1 : 2);
    }

    private void play(int at, int who) {
        put = last = at;
        time = 0;
        stones[at] = who;
        for (int dir = 0; dir < 9; dir++) {
            int dx = dir % 3 - 1, dy = dir / 3 - 1, x = at % 8 + dx, y = at / 8 + dy, n = 0;
            if (dir == 4) continue;
            while (x >= 0 && y >= 0 && x < 8 && y < 8 && stones[y * 8 + x] == 3 - who) {
                x += dx;
                y += dy;
                n++;
            }
            if (n == 0 || x < 0 || y < 0 || x > 7 || y > 7 || stones[y * 8 + x] != who || y * 8 + x == at) continue;
            for (int k = 1; k <= n; k++) {
                int s = (at / 8 + dy * k) * 8 + at % 8 + dx * k;
                if (turns[s] < 0) turns[s] = .12f + .075f * k;
            }
        }
        // They are turned when the rules say so, and shown before that.
        for (int i = 0; i < 64; i++) if (turns[i] >= 0) stones[i] = who + 4;
        wake();
    }

    private static final float TURN = .30f;

    @Override boolean tick(float dt) {
        boolean more = super.tick(dt);
        if (put == NONE) return more;
        float was = time, most = .16f;
        time += dt;
        if (was < .12f && time >= .12f) {
            sound(Tones.STONE, .8f, 1);
            feel(false);
        }
        for (float t : turns) {
            if (t < 0) continue;
            most = Math.max(most, t + TURN);
            if (was < t + TURN * .8f && time >= t + TURN * .8f) sound(Tones.STONE, .3f, 1.1f + t);
        }
        if (time > most + .05f) {
            for (int i = 0; i < 64; i++) if (stones[i] > 4) stones[i] -= 4;
            Arrays.fill(turns, -1);
            put = NONE;
            ended();
        }
        return true;
    }

    @Override void arrived(int[] way) { }

    @Override boolean can(int s) { return false; }

    @Override void drop(int s, boolean dragged) {
        if (sent || put != NONE || s == NONE || gone > one || Arrays.stream(can).noneMatch(x -> x == s)) return;
        sent = true;
        play(s, mine() ? 1 : 2);
        out.accept(Games.hex(s));
    }

    @Override boolean flipped() { return false; }

    private void stone(Canvas c, int who, float x, float y, float up, float wide) {
        float s = looks[0].getWidth() / 2f * (1 + .22f * up);
        Stuff.shadow(c, x + one * (.05f + .2f * up), y + one * (.08f + .24f * up), s * (.35f + .9f * Math.abs(wide)), s * 1.24f, .6f - .2f * up);
        p.setColor(-1);
        float h = one * .2f * up;
        if (Math.abs(wide) < .16f) {
            // Seen from its edge, both colors.
            p.setColor(0xff33373a);
            c.drawRoundRect(x - s * .12f, y - s - h, x, y + s - h, s * .1f, s * .1f, p);
            p.setColor(0xffe6e0d4);
            c.drawRoundRect(x, y - s - h, x + s * .12f, y + s - h, s * .1f, s * .1f, p);
            return;
        }
        c.drawBitmap(looks[who - 1], null, new RectF(x - s * Math.abs(wide), y - s - h, x + s * Math.abs(wide), y + s - h), p);
    }

    @Override void paint(Canvas c) {
        if (looks == null || stones.length < 64) return;
        c.drawBitmap(board, 0, top, null);
        boolean ours = turn() && !sent && put == NONE;
        if (ours)
            for (int s : can) {
                p.setColor(Stuff.clear(mine() ? 0xff14181a : -1, mine() ? .26f : .34f));
                c.drawCircle(cx(s), cy(s), one * .13f, p);
            }
        int[] n = new int[2];
        for (int i = 0; i < 64; i++) {
            int k = stones[i];
            if (k == 0) continue;
            n[(k > 4 ? k - 4 : k) - 1]++;
            if (i == put) {
                float t = out(time / .13f);
                stone(c, k, cx(i), cy(i), 1.3f * (1 - t), 1);
            } else if (k > 4) {
                float t = smooth((time - turns[i]) / TURN);
                int who = k - 4;
                stone(c, t < .5f ? 3 - who : who, cx(i), cy(i), (float) Math.sin(Math.PI * t), (float) Math.cos(Math.PI * t));
            } else {
                stone(c, k, cx(i), cy(i), 0, 1);
            }
            if (i == last && put == NONE) {
                p.setColor(Stuff.clear(0xffe0483c, .9f));
                c.drawCircle(cx(i), cy(i), one * .06f, p);
            }
        }
        if (!live) return;
        int me = mine() ? 0 : 1;
        name(c, true, looks[me], "" + n[me]);
        name(c, false, looks[1 - me], "" + n[1 - me]);
    }

    @Override String say() {
        int n = 0, m = 0;
        for (int s : stones) {
            if (s == 0) continue;
            if (s % 4 == 1 == mine()) n++;
            else m++;
        }
        return "You have " + n + " stones, they have " + m + ".";
    }
}
