package org.avilalabs.allodialmessages;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import java.nio.ByteBuffer;
import java.util.ArrayDeque;
import java.util.ArrayList;

/**
 * Lines that the two draw with a finger on the picture of either one. They fade after a while, and nothing of them is kept. A point is where it
 * lies in the picture, from 0 to 65535 across and down, upright and not mirrored, as it was sent. So it is at the same place on both phones,
 * whatever their screens cut off.
 */
final class CallInk extends View {
    /** Where the two pictures are on this screen, which only the page knows. */
    interface Pictures {
        /** Whether this point of the screen is on one's own picture, on theirs, or on neither: 1, 0 or -1. */
        int under(float x, float y);

        /** Keeps what is drawn on this picture from covering the other one. False if it isn't there. */
        boolean clip(Canvas c, boolean own);

        /** From a point of the picture to one of the screen, both from and into `p`. */
        void toScreen(boolean own, float[] p);

        void toPicture(boolean own, float[] p);

        /** How wide the picture is on this screen. */
        float across(boolean own);

        /** What the other one draws has come or gone, or what you draw has moved to another picture. */
        void changed();
    }

    static final int[] COLORS = {0xffffffff, 0xffe6b44c, 0xffc8503c, 0xff11604f, 0xff5f8fb0};
    private static final int LINES = 64, POINTS = 4000, BATCH = 24;
    /** In the place of the color, without points, as in calls/src/small.rs. */
    private static final int END = 253, UNDO = 254, WIPE = 255;
    /** How long a line stays and fades, and how often what was drawn is sent. What can't go within a second is left out. */
    private static final long STAYS = 6000, FADES = 1000, EACH = 100, LATE = 1000;

    private static final class Line {
        /** Drawn by the other one, and on one's own picture. */
        boolean theirs, own, ended;
        /** Something of it has left, so taking it back has to be told. */
        boolean told;
        int no, color;
        long at;
        /** Across in the upper half, down in the lower one. */
        final ArrayList<Integer> points = new ArrayList<>();
    }

    /** Points that wait to be sent, or without points what became of a line. Those are tried until they have gone. */
    private static final class Out {
        byte whose, no, color;
        long at;
        final ArrayList<Integer> points = new ArrayList<>();
        Line line;

        boolean rubs() { return (color & 255) >= END; }

        boolean goesOn(Out o) { return !rubs() && whose == o.whose && no == o.no && color == o.color; }
    }

    int color = 1;
    private Pictures pictures;
    private final ArrayList<Line> lines = new ArrayList<>();
    private final ArrayDeque<Out> waits = new ArrayDeque<>();
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final float[] p = new float[2];
    private final float d;
    private boolean draws, sending, ticks, onOwn;
    /** The line under the finger, its finger, and where the last point was on the screen. */
    private Line now;
    private int finger, no;
    /** Changes when nothing that was on its way is wanted anymore. */
    private int age;
    private float lastX, lastY;

    CallInk(Context c) {
        super(c);
        d = c.getResources().getDisplayMetrics().density;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    void over(Pictures of) { pictures = of; }

    /** Whether one finger draws now. */
    void draws(boolean is) {
        draws = is;
        now = null;
        onOwn = false;
    }

    /** Whether the last line that was drawn here went on one's own picture. */
    boolean onOwn() { return onOwn; }

    /** Whether something of the other one's can be seen, and whether some of it is on one's own picture. */
    boolean theirs(boolean ownOnly) {
        for (Line l : lines) if (l.theirs && (l.own || !ownOnly)) return true;
        return false;
    }

    /** One of the pictures has gone, and what was drawn on it goes too. */
    void clear(boolean own) {
        if (now != null && now.own == own) now = null;
        waits.removeIf(o -> !o.rubs() && (o.whose == 0) == own);
        if (own) onOwn = false;
        if (lines.removeIf(l -> l.own == own)) {
            invalidate();
            post(this::tell);
        }
    }

    void clear() {
        clear(true);
        clear(false);
        waits.clear();
        age++;
    }

    // -- taking back

    /** Takes back the newest line that you drew and still see. */
    void undo() {
        Line l = null;
        for (int i = lines.size() - 1; i >= 0 && l == null; i--) if (!lines.get(i).theirs) l = lines.get(i);
        if (l == null) return;
        Line gone = l;
        lines.remove(gone);
        if (now == gone) now = null;
        waits.removeIf(o -> o.line == gone);
        // Told about a line that never got there, the other one would have nothing to take away.
        if (gone.told) rubs((byte) (gone.own ? 0 : 1), (byte) gone.no, UNDO);
        invalidate();
    }

    /** Takes away all that you drew, on both pictures. */
    void wipe() {
        lines.removeIf(l -> !l.theirs);
        now = null;
        // Whatever still waits is taken back by this too.
        waits.clear();
        age++;
        rubs((byte) 0, (byte) 0, WIPE);
        invalidate();
    }

    private void rubs(byte whose, byte line, int what) {
        Out o = new Out();
        o.whose = whose;
        o.no = line;
        o.color = (byte) what;
        waits.add(o);
        ticks();
    }

    private void ticks() {
        if (ticks) return;
        ticks = true;
        postDelayed(send, EACH);
    }

    /** The finger has left the line. */
    private void ends() {
        if (now != null && !now.points.isEmpty()) rubs((byte) (now.own ? 0 : 1), (byte) now.no, END);
        now = null;
    }

    private void tell() { if (pictures != null) pictures.changed(); }

    /** What has come from the other one: whose picture, the line, the color, and the points. */
    void came(byte[] b) {
        if (b.length < 3 || b.length > 99 || (b.length - 3) % 4 != 0 || b[0] < 0 || b[0] > 1) return;
        // Their own picture is the other one here.
        boolean own = b[0] == 1;
        if (b.length == 3) {
            rubbed(own, b[1], b[2] & 255);
            return;
        }
        if (b[2] < 0 || b[2] >= COLORS.length) return;
        boolean had = theirs(own);
        Line l = null;
        for (int i = lines.size() - 1; i >= 0 && l == null; i--) if (lines.get(i).theirs) l = lines.get(i);
        if (l == null || l.ended || l.no != b[1] || l.color != b[2] || l.own != own) l = line(true, own, b[1], b[2]);
        ByteBuffer in = ByteBuffer.wrap(b, 3, b.length - 3);
        while (in.remaining() >= 4) l.points.add(in.getInt());
        l.at = SystemClock.uptimeMillis();
        bounded();
        invalidate();
        if (!had) tell();
    }

    /** What they did with a line of theirs, or with all of them. Yours aren't touched. */
    private void rubbed(boolean own, int line, int what) {
        if (what == WIPE) {
            if (!lines.removeIf(l -> l.theirs)) return;
        } else if (what == END || what == UNDO) {
            Line l = null;
            for (int i = lines.size() - 1; i >= 0 && l == null; i--) {
                Line at = lines.get(i);
                if (at.theirs && at.own == own && at.no == line) l = at;
            }
            if (l == null) return;
            if (what == END) {
                l.ended = true;
                return;
            }
            lines.remove(l);
        } else return;
        invalidate();
        tell();
    }

    private Line line(boolean theirs, boolean own, int no, int color) {
        Line l = new Line();
        l.theirs = theirs;
        l.own = own;
        l.no = no;
        l.color = color;
        lines.add(l);
        return l;
    }

    private void bounded() {
        int all = 0;
        for (Line l : lines) all += l.points.size();
        while (lines.size() > LINES || all > POINTS && lines.size() > 1) all -= lines.remove(0).points.size();
        while (all > POINTS) {
            lines.get(0).points.remove(0);
            all--;
        }
    }

    // -- the finger

    @SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(MotionEvent m) {
        if (!draws || pictures == null) return false;
        switch (m.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                int on = pictures.under(m.getX(), m.getY());
                if (on < 0) return true;
                boolean moved = onOwn != (on == 1);
                onOwn = on == 1;
                finger = m.getPointerId(0);
                no = (no + 1) & 255;
                now = line(false, onOwn, no, color);
                add(m.getX(), m.getY(), true);
                if (moved) tell();
            }
            case MotionEvent.ACTION_MOVE -> {
                int i = now == null ? -1 : m.findPointerIndex(finger);
                if (i < 0) return true;
                for (int k = 0; k < m.getHistorySize(); k++) add(m.getHistoricalX(i, k), m.getHistoricalY(i, k), false);
                add(m.getX(i), m.getY(i), false);
            }
            // A second finger does nothing, and the line ends with the first one.
            case MotionEvent.ACTION_POINTER_UP -> { if (m.getPointerId(m.getActionIndex()) == finger) ends(); }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> ends();
            default -> { }
        }
        return true;
    }

    private void add(float x, float y, boolean first) {
        if (now == null || !first && Math.hypot(x - lastX, y - lastY) < 3 * d) return;
        lastX = x;
        lastY = y;
        p[0] = x;
        p[1] = y;
        pictures.toPicture(now.own, p);
        int point = Math.round(Look.clamp(p[0], 0, 1) * 65535) << 16 | Math.round(Look.clamp(p[1], 0, 1) * 65535);
        now.points.add(point);
        now.at = SystemClock.uptimeMillis();
        Out o = waits.peekLast();
        // The other one is told whose picture it is from where they are.
        byte whose = (byte) (now.own ? 0 : 1);
        if (o == null || o.line != now) {
            o = new Out();
            o.line = now;
            o.whose = whose;
            o.no = (byte) now.no;
            o.color = (byte) now.color;
            o.at = now.at;
            waits.add(o);
        }
        if (o.points.isEmpty()) o.at = now.at;
        o.points.add(point);
        bounded();
        invalidate();
        ticks();
    }

    // -- sending, only while there is something

    private final Runnable send = this::send;

    private void send() {
        long at = SystemClock.uptimeMillis();
        waits.removeIf(o -> !o.rubs() && at - o.at > LATE);
        Out o = sending ? null : waits.pollFirst();
        if (o != null) {
            while (!waits.isEmpty() && waits.peekFirst().goesOn(o)) o.points.addAll(waits.removeFirst().points);
            int n = Math.min(o.points.size(), BATCH);
            ByteBuffer b = ByteBuffer.allocate(3 + 4 * n).put(o.whose).put(o.no).put(o.color);
            // If there are more, they are taken evenly from all of them, with the last one.
            for (int i = 0; i < n; i++) b.putInt(o.points.get((i + 1) * o.points.size() / n - 1));
            Out out = o;
            int of = age;
            sending = true;
            if (out.line != null) out.line.told = true;
            Calls.small(CallFun.DRAWING, b.array(), sent -> {
                sending = false;
                // Points that didn't go are worth another try only while their line is there.
                if (!sent && of == age && (out.rubs() || draws && lines.contains(out.line))) waits.addFirst(out);
            });
        }
        ticks = !waits.isEmpty() || sending;
        if (ticks) postDelayed(send, EACH);
    }

    // -- what is seen

    @Override protected void onDraw(Canvas c) {
        if (pictures == null || lines.isEmpty()) return;
        long at = SystemClock.uptimeMillis(), next = Long.MAX_VALUE;
        boolean had = theirs(false), own = theirs(true);
        lines.removeIf(l -> l != now && at - l.at >= STAYS + FADES);
        for (Line l : lines) {
            long age = l == now ? 0 : at - l.at;
            next = Math.min(next, Math.max(0, STAYS - age));
            c.save();
            if (pictures.clip(c, l.own) && !l.points.isEmpty()) stroke(c, l, Look.clamp((STAYS + FADES - age) / (float) FADES, 0, 1));
            c.restore();
        }
        // Nothing goes on once the last line is gone.
        if (next == 0) postInvalidateOnAnimation();
        else if (!lines.isEmpty()) postInvalidateDelayed(next);
        if (had != theirs(false) || own != theirs(true)) post(this::tell);
    }

    private void stroke(Canvas c, Line l, float there) {
        float wide = Math.max(3 * d, pictures.across(l.own) * .011f);
        paint.setStrokeWidth(wide);
        paint.setColor(COLORS[l.color]);
        paint.setAlpha((int) (255 * there));
        // So that a light line shows on a light wall.
        paint.setShadowLayer(2 * d, 0, 0, (int) (90 * there) << 24);
        path.rewind();
        for (int i = 0; i < l.points.size(); i++) {
            int point = l.points.get(i);
            p[0] = (point >>> 16) / 65535f;
            p[1] = (point & 0xffff) / 65535f;
            pictures.toScreen(l.own, p);
            if (i == 0) path.moveTo(p[0], p[1]);
            else path.lineTo(p[0], p[1]);
        }
        // A tap is a dot.
        if (l.points.size() == 1) path.lineTo(p[0] + .1f, p[1]);
        c.drawPath(path, paint);
    }
}
