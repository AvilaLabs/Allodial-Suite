package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Path;
import android.graphics.RectF;
import java.util.ArrayList;
import org.json.JSONObject;

/** Draughts, with turned stones. A king has a second one on top. */
final class DraughtsView extends Tiles {
    private int[] stones = {}, last = {};
    private int[][] can = {};
    /** The way that was chosen so far. */
    private final ArrayList<Integer> path = new ArrayList<>();
    private final ArrayList<Integer> gone_ = new ArrayList<>();
    private Bitmap[] looks;
    private boolean sent;
    private int passed;

    DraughtsView(MainActivity on) { super(on); }

    @Override void cut(int size) {
        int s = Math.round(size * .80f);
        looks = new Bitmap[4];
        for (int i = 0; i < 4; i++) {
            int color = i % 2 == 0 ? 0xfff0e7d6 : 0xff3a3e42;
            boolean king = i > 1;
            looks[i] = Stuff.kept("man" + i + "," + s, () -> {
                Bitmap b = Stuff.round("man", s, color, .6f, r -> r > .88f ? -(r - .88f) * 13 : (float) Math.sin((r - .1f) * 26) * (r < .22f ? 0 : r > .82f ? .2f : .34f));
                if (!king) return b;
                int[] px = new int[s * s];
                b.getPixels(px, 0, s, 0, 0, s, s);
                Path q = new Path();
                float[] at = {27, 66, 24, 37, 38, 49, 50, 29, 62, 49, 76, 37, 73, 66};
                q.moveTo(at[0], at[1]);
                for (int k = 2; k < at.length; k += 2) q.lineTo(at[k], at[k + 1]);
                q.close();
                q.addRoundRect(27, 69, 73, 75, 2, 2, Path.Direction.CW);
                Stuff.carved(px, s, s, q, s / 100f, 0xffe3c264, .7f, 5);
                return Stuff.of(px, s, s);
            });
        }
    }

    private void read(JSONObject v) {
        stones = Games.numbers(v.optString("board"));
        String[] all = v.optString("can").split(" ");
        can = new int[all[0].isEmpty() ? 0 : all.length][];
        for (int i = 0; i < can.length; i++) can[i] = Games.numbers(all[i]);
        last = Games.numbers(v.optString("last"));
        path.clear();
        gone_.clear();
        way = new int[0];
    }

    @Override void rest() {
        read(v);
        sent = false;
    }

    @Override boolean shown(Step s) { return s.mine && sent; }

    @Override void go(Step s) {
        read(s.before);
        play(s.move);
    }

    private void play(int[] m) {
        last = m;
        passed = 0;
        gone_.clear();
        send(m);
    }

    /** What lies between two squares of a jump. */
    private int between(int a, int b) { return Math.abs(a / 8 - b / 8) == 2 ? (a + b) / 2 : NONE; }

    @Override boolean tick(float dt) {
        if (way.length > 1) {
            int now = Math.min(way.length - 1, (int) ((along + .4f / (way.length - 1)) * (way.length - 1)));
            for (; passed < now; passed++) {
                int b = between(way[passed], way[passed + 1]);
                if (b == NONE) continue;
                gone_.add(b);
                sound(Tones.WOOD, .8f, .85f + .06f * passed);
                feel(false);
            }
        }
        return super.tick(dt);
    }

    @Override void arrived(int[] w) {
        int k = stones[w[0]], to = w[w.length - 1];
        for (int i = 1; i < w.length; i++) {
            int b = between(w[i - 1], w[i]);
            if (b != NONE) stones[b] = 0;
        }
        gone_.clear();
        stones[w[0]] = 0;
        boolean crowned = k < 3 && (k == 1 ? to < 8 : to > 55);
        stones[to] = crowned ? k + 2 : k;
        sound(Tones.WOOD, .7f, crowned ? 1.3f : 1);
        ended();
    }

    private boolean begins(int[] m) {
        if (m.length < path.size()) return false;
        for (int i = 0; i < path.size(); i++) if (m[i] != path.get(i)) return false;
        return true;
    }

    @Override boolean can(int s) {
        if (sent) return false;
        if (path.size() > 1) return path.get(path.size() - 1) == s;
        for (int[] m : can) if (m[0] == s) return true;
        return false;
    }

    @Override void picked(int s) {
        if (path.size() > 1) return;
        path.clear();
        path.add(s);
    }

    @Override void drop(int s, boolean dragged) {
        if (path.isEmpty() || s == NONE || sent) return;
        int n = path.size(), ends = 0;
        int[] whole = null;
        for (int[] m : can) {
            if (!begins(m) || m.length <= n) continue;
            if (m[n] == s) {
                path.add(s);
                whole = null;
                ends = 0;
                break;
            }
            if (m[m.length - 1] == s) {
                whole = m;
                ends++;
            }
        }
        if (ends == 1) {
            commit(whole, false);
            return;
        }
        if (path.size() == n) {
            if (!dragged) path.clear();
            return;
        }
        for (int[] m : can)
            if (begins(m) && m.length == path.size()) {
                commit(m, dragged && m.length == 2);
                return;
            }
        sound(Tones.WOOD, .5f, 1);
    }

    private void commit(int[] m, boolean there) {
        int done = path.size() > 2 ? path.size() - 2 : 0;
        sent = true;
        path.clear();
        play(m);
        // What was gone through by hand isn't shown again.
        if (there) along = 1;
        else if (done > 0) along = (float) done / (m.length - 1);
        out.accept(Games.hex(m));
    }

    private void stone(Canvas c, int k, float x, float y, float up, float seen) {
        float s = looks[0].getWidth() / 2f * (1 + .12f * up), h = one * .16f * up;
        Stuff.shadow(c, x + one * (.06f + .14f * up), y + one * (.08f + .16f * up), s * 1.28f, s * 1.28f, (.62f - .15f * up) * seen);
        p.setColor(-1);
        p.setAlpha((int) (255 * seen));
        int color = k % 2 == 1 ? 0 : 1;
        if (k > 2) {
            c.drawBitmap(looks[color], null, new RectF(x - s, y - s - h, x + s, y + s - h), p);
            y -= one * .07f;
        }
        c.drawBitmap(looks[color + (k > 2 ? 2 : 0)], null, new RectF(x - s, y - s - h, x + s, y + s - h), p);
        p.setAlpha(255);
    }

    @Override void paint(Canvas c) {
        if (looks == null || stones.length < 64) return;
        c.drawBitmap(board, 0, top, null);
        for (int s : last) tint(c, s, 0xfff0c94a, dark ? .14f : .22f);
        int at = path.isEmpty() ? NONE : path.get(path.size() - 1);
        boolean ours = turn() && !sent && way.length == 0;
        if (ours && path.isEmpty())
            for (int[] m : can) {
                p.setStyle(android.graphics.Paint.Style.STROKE);
                p.setStrokeWidth(2 * d);
                p.setColor(Stuff.clear(dark ? 0xffe3c878 : -1, .75f));
                c.drawCircle(cx(m[0]), cy(m[0]), one * .45f, p);
                p.setStyle(android.graphics.Paint.Style.FILL);
            }
        if (ours && at != NONE)
            for (int[] m : can) if (begins(m) && m.length > path.size()) spot(c, m[path.size()], false);
        for (int i = 0; i < 64; i++) {
            if (stones[i] == 0 || way.length > 0 && i == way[0] || !path.isEmpty() && i == path.get(0)) continue;
            boolean taken = gone_.contains(i);
            if (taken) continue;
            stone(c, stones[i], cx(i), cy(i), 0, 1);
        }
        if (at != NONE && !held()) stone(c, stones[path.get(0)], cx(at), cy(at), .35f + lift.at * .3f, 1);
        if (at != NONE && held()) stone(c, stones[path.get(0)], fx, fy - one * .2f, 1, 1);
        if (way.length > 0) {
            boolean jump = between(way[leg()], way[leg() + 1]) != NONE;
            stone(c, stones[way[0]], wayX(), wayY(), (float) Math.sin(Math.PI * part()) * (jump ? 1.5f : .5f), 1);
        }
        if (!live) return;
        int[] n = new int[2];
        for (int s : stones) if (s > 0) n[(s - 1) % 2]++;
        int me = mine() ? 0 : 1;
        name(c, true, looks[me], n[me] + (n[me] == 1 ? " stone" : " stones"));
        name(c, false, looks[1 - me], n[1 - me] + (n[1 - me] == 1 ? " stone" : " stones"));
    }

    @Override String say() {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < stones.length; i++)
            if (stones[i] > 0) s.append(stones[i] % 2 == 1 == mine() ? "you " : "they ").append(stones[i] > 2 ? "king " : "").append((char) ('a' + i % 8))
                .append(8 - i / 8).append(", ");
        return s.toString();
    }
}
