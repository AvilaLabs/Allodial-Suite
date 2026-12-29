package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;

/** A drawing as strokes on a field of 256 by 256. The rules in the core say what the bytes look like. */
final class Strokes {
    /** The last one is the paper, to rub something out. */
    static final int[] COLORS = {0xff25282c, 0xffcf3d33, 0xfff08a24, 0xfff2c230, 0xff2f9a57, 0xff2b6fc9, 0xff8a4fa8, 0xff8a5a3a, 0};
    static final String[] NAMES = {"Black", "Red", "Orange", "Yellow", "Green", "Blue", "Purple", "Brown", "Eraser"};
    static final float[] BRUSHES = {3.2f, 7, 17};
    /** How many bytes of strokes go into one move, and how many points one stroke has at most, so that it fits. */
    private static final int ROOM = 237, POINTS = (ROOM - 5) / 2 + 1;

    static final class Stroke {
        final int color, brush;
        /** In 16ths of a second. */
        final int time;
        /** One after the other, x and y. */
        final int[] at;
        private final Path path = new Path();
        private PathMeasure measure;

        Stroke(int color, int brush, int time, int[] at) {
            this.color = color;
            this.brush = brush;
            this.time = Math.max(1, Math.min(255, time));
            this.at = at;
            trace(path, at, at.length);
        }

        float seconds() { return time / 16f; }

        /** Up to a part of its length. */
        private Path upto(float t) {
            if (t >= 1) return path;
            if (measure == null) measure = new PathMeasure(path, false);
            Path some = new Path();
            measure.getSegment(0, Math.max(.01f, measure.getLength() * t), some, true);
            return some;
        }
    }

    /**
     * A line through the points, of which `n` numbers are there. Where it bends a little it is round, and a corner stays a corner: only its
     * very tip is rounded.
     */
    static void trace(Path to, int[] at, int n) {
        to.rewind();
        if (n < 2) return;
        to.moveTo(at[0] + .5f, at[1] + .5f);
        // A dot is a very short line.
        if (n == 2) to.lineTo(at[0] + .52f, at[1] + .5f);
        for (int i = 2; i + 3 < n; i += 2) {
            float x = at[i] + .5f, y = at[i + 1] + .5f, ax = at[i - 2] - at[i], ay = at[i - 1] - at[i + 1], bx = at[i + 2] - at[i], by = at[i + 3] - at[i + 1];
            float a = Math.max(.01f, (float) Math.hypot(ax, ay)), b = Math.max(.01f, (float) Math.hypot(bx, by));
            boolean corner = -(ax * bx + ay * by) / (a * b) < .64f;
            float f = corner ? Math.min(.5f, 3.5f / a) : .5f, g = corner ? Math.min(.5f, 3.5f / b) : .5f;
            to.lineTo(x + ax * f, y + ay * f);
            to.quadTo(x, y, x + bx * g, y + by * g);
        }
        if (n > 2) to.lineTo(at[n - 2] + .5f, at[n - 1] + .5f);
    }

    // -- as bytes

    /** The core has checked them, and what isn't whole is left out all the same. */
    static List<Stroke> read(String hex) {
        List<Stroke> all = new ArrayList<>();
        int i = 0, n = hex.length() / 2;
        while (i + 5 <= n) {
            int look = at(hex, i), many = at(hex, i + 1), time = at(hex, i + 2);
            if (many == 0 || i + 5 + 2 * (many - 1) > n || (look & 15) >= COLORS.length || look >> 4 >= BRUSHES.length) break;
            int[] at = new int[2 * many];
            at[0] = at(hex, i + 3);
            at[1] = at(hex, i + 4);
            i += 5;
            for (int k = 2; k < at.length; k++) at[k] = at[k - 2] + (byte) at(hex, i++);
            all.add(new Stroke(look & 15, look >> 4, time, at));
        }
        return all;
    }

    private static int at(String hex, int i) { return Integer.parseInt(hex, 2 * i, 2 * i + 2, 16); }

    /** What was drawn, in pieces that fit into a move each. */
    static List<byte[]> pack(List<Stroke> all) {
        List<byte[]> out = new ArrayList<>();
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (Stroke s : all) {
            byte[] one = bytes(s);
            if (b.size() + one.length > ROOM) {
                out.add(b.toByteArray());
                b.reset();
            }
            b.write(one, 0, one.length);
        }
        if (b.size() > 0) out.add(b.toByteArray());
        return out;
    }

    private static byte[] bytes(Stroke s) {
        byte[] b = new byte[5 + s.at.length - 2];
        b[0] = (byte) (s.brush << 4 | s.color);
        b[1] = (byte) (s.at.length / 2);
        b[2] = (byte) s.time;
        b[3] = (byte) s.at[0];
        b[4] = (byte) s.at[1];
        for (int k = 2; k < s.at.length; k++) b[3 + k] = (byte) (s.at[k] - s.at[k - 2]);
        return b;
    }

    // -- from a finger

    /** What a finger drew, with only the points that it needs. A long line becomes several that go on from each other. */
    static List<Stroke> of(int color, int brush, float seconds, List<int[]> raw) {
        boolean[] keep = new boolean[raw.size()];
        keep[0] = keep[raw.size() - 1] = true;
        thin(raw, keep, 0, raw.size() - 1);
        List<int[]> points = new ArrayList<>();
        for (int i = 0; i < raw.size(); i++) {
            if (!keep[i]) continue;
            int[] to = raw.get(i), from = points.isEmpty() ? to : points.get(points.size() - 1);
            // One step is a byte, so a longer one gets points in between.
            int far = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])), parts = Math.max(1, (far + 119) / 120);
            for (int k = 1; k <= parts; k++) points.add(new int[] {from[0] + (to[0] - from[0]) * k / parts, from[1] + (to[1] - from[1]) * k / parts});
        }
        List<Stroke> out = new ArrayList<>();
        int all = points.size();
        for (int i = 0; i == 0 || i < all - 1; i += POINTS - 1) {
            int n = Math.min(POINTS, all - i);
            int[] at = new int[2 * n];
            for (int k = 0; k < n; k++) {
                at[2 * k] = points.get(i + k)[0];
                at[2 * k + 1] = points.get(i + k)[1];
            }
            out.add(new Stroke(color, brush, Math.round(seconds * 16 * n / all), at));
        }
        return out;
    }

    /** Leaves out points that lie on the line between their neighbors anyway. Without calling itself, as a line may be very long. */
    private static void thin(List<int[]> raw, boolean[] keep, int first, int end) {
        ArrayList<int[]> open = new ArrayList<>();
        open.add(new int[] {first, end});
        while (!open.isEmpty()) {
            int[] o = open.remove(open.size() - 1), a = raw.get(o[0]), b = raw.get(o[1]);
            double dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, most = .8;
            int at = -1;
            for (int i = o[0] + 1; i < o[1]; i++) {
                int[] q = raw.get(i);
                double t = l == 0 ? 0 : Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l));
                double far = Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
                if (far > most) {
                    most = far;
                    at = i;
                }
            }
            if (at < 0) continue;
            keep[at] = true;
            open.add(new int[] {o[0], at});
            open.add(new int[] {at, o[1]});
        }
    }

    // -- on the paper

    private static final float PAUSE = .10f;

    /** How long it took, with a short pause after each stroke. */
    static float seconds(List<Stroke> all) {
        float t = 0;
        for (Stroke s : all) t += s.seconds() + PAUSE;
        return t;
    }

    /** How many strokes have begun by then. */
    static int begun(List<Stroke> all, float t) {
        int n = 0;
        for (Stroke s : all) {
            if (t <= 0) break;
            n++;
            t -= s.seconds() + PAUSE;
        }
        return n;
    }

    /** As it was after `t` seconds, on a square of paper. */
    static void draw(Canvas c, Paint p, List<Stroke> all, float x, float y, float side, int paper, float t) {
        begin(c, p, x, y, side);
        for (Stroke s : all) {
            if (t <= 0) break;
            line(c, p, s.upto(t / s.seconds()), s.color, s.brush, paper);
            t -= s.seconds() + PAUSE;
        }
        end(c, p);
    }

    static void begin(Canvas c, Paint p, float x, float y, float side) {
        c.save();
        c.clipRect(x, y, x + side, y + side);
        c.translate(x, y);
        c.scale(side / 256, side / 256);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);
    }

    static void line(Canvas c, Paint p, Path q, int color, int brush, int paper) {
        p.setColor(color == COLORS.length - 1 ? paper : COLORS[color]);
        p.setStrokeWidth(BRUSHES[brush]);
        c.drawPath(q, p);
    }

    static void end(Canvas c, Paint p) {
        p.setStyle(Paint.Style.FILL);
        p.setStrokeCap(Paint.Cap.BUTT);
        p.setStrokeJoin(Paint.Join.MITER);
        c.restore();
    }

    private Strokes() { }
}
