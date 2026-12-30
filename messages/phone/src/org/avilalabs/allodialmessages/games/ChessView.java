package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;
import java.util.function.Consumer;
import org.json.JSONObject;

/** Chess, with pieces that were turned on a lathe. */
final class ChessView extends Tiles {
    private static final String NAMES = "PNBRQKpnbrqk";
    private static final int[] WORTH = {1, 3, 3, 5, 9, 0};

    private char[] board = new char[0];
    private int[][] can = {};
    private int[] last = {};
    private int check = NONE, chosen = NONE, sent = NONE;
    /** A pawn that arrives waits until it is said what it becomes. */
    private int becomes = NONE, comes = NONE;
    private int with;
    private boolean offer, over;
    private Bitmap[] pieces;
    /** What was taken fades where it stood. */
    private char gone_ = '.';
    private int goneAt;
    /** The other one that moves when a king castles. */
    private int rook = NONE, rookTo;
    private final Spring fall = new Spring(60, 7);

    ChessView(MainActivity on) { super(on); }

    // -- pieces

    @Override void cut(int size) {
        pieces = new Bitmap[12];
        for (int i = 0; i < 12; i++) {
            int k = i;
            pieces[i] = Stuff.kept("chess" + i + "," + size, () -> piece(k % 6, k > 5, size));
        }
    }

    private static Bitmap piece(int kind, boolean black, int size) {
        int color = black ? 0xff3a3e42 : 0xfff3ead9;
        float gloss = black ? .75f : .5f;
        int[] px = new int[size * size];
        switch (kind) {
            case 0 -> Stuff.turned(px, size, color, gloss, 25, 0, 26.5f, 5.6f, 30, 9.8f, 37, 12, 43, 10.2f, 46.5f, 6.8f, 48, 12, 50.5f, 12.5f, 52, 8,
                58, 7.2f, 67, 9, 75, 13, 79, 17.5f, 81, 20, 84, 20.5f, 87, 23, 92.5f, 23.5f, 95, 21);
            case 1 -> {
                Stuff.turned(px, size, color, gloss, 73, 17, 78, 18.5f, 81, 21, 84, 21.5f, 87, 24.5f, 92.5f, 25, 95, 22.5f);
                Path h = new Path();
                h.moveTo(33, 80);
                h.cubicTo(33, 66, 46, 62, 47, 50);
                h.cubicTo(42, 55, 37, 54, 33, 58);
                h.cubicTo(29, 62, 24, 61, 21, 57);
                h.cubicTo(19, 52, 24, 46, 27, 40);
                h.cubicTo(29, 33, 32, 27, 38, 23);
                h.lineTo(39, 12);
                h.lineTo(47, 19);
                h.cubicTo(63, 20, 75, 36, 73, 57);
                h.cubicTo(72, 67, 69, 72, 69, 80);
                h.close();
                Stuff.carved(px, size, size, h, size / 100f, color, gloss, 11);
                Path mane = new Path();
                mane.moveTo(50, 24);
                mane.cubicTo(62, 28, 69, 42, 67, 62);
                mane.cubicTo(65, 46, 59, 33, 50, 27);
                mane.close();
                Stuff.carved(px, size, size, mane, size / 100f, Stuff.shade(color, -.22f), gloss, 3);
                Path eye = new Path();
                eye.addCircle(39, 34, 2.4f, Path.Direction.CW);
                eye.addCircle(25, 53, 1.3f, Path.Direction.CW);
                Stuff.carved(px, size, size, eye, size / 100f, black ? 0xffc9c2b4 : 0xff4a443b, 0, 2);
            }
            case 2 -> {
                Stuff.turned(px, size, color, gloss, 9, 0, 10.5f, 3.2f, 13, 3.6f, 15.5f, 1.8f, 17, 3.4f, 24, 9.5f, 31, 12, 38, 10.6f, 43, 6.5f, 45, 13,
                    48, 13, 49.5f, 8, 60, 7.6f, 72, 12, 78, 17, 81, 21, 84, 21.5f, 87, 24, 92.5f, 24.5f, 95, 22);
                Path cut = new Path();
                cut.moveTo(53, 17);
                cut.lineTo(56.5f, 19);
                cut.lineTo(51, 30);
                cut.lineTo(48.5f, 28.8f);
                cut.close();
                Stuff.carved(px, size, size, cut, size / 100f, Stuff.shade(color, black ? -.6f : -.42f), 0, 2);
            }
            case 3 -> {
                Stuff.turned(px, size, color, gloss, 19, 16.5f, 21, 17.5f, 31, 17.5f, 34, 14, 37, 11.5f, 55, 11.5f, 70, 14, 77, 18, 80, 21.5f, 84, 22, 87, 25,
                    92.5f, 25.5f, 95, 23);
                for (float x : new float[] {41, 53.5f}) {
                    Path q = new Path();
                    q.addRect(x, 15, x + 5.5f, 25.5f, Path.Direction.CW);
                    Stuff.carved(px, size, size, q, size / 100f, Stuff.shade(color, black ? -.62f : -.38f), 0, 1);
                }
            }
            case 4 -> {
                Stuff.turned(px, size, color, gloss, 14, 6, 17, 15.5f, 20, 15, 30, 9.6f, 37, 8, 39, 14, 42, 14, 44, 8.6f, 58, 8.2f, 71, 12.5f, 78, 18, 81, 22,
                    84, 22.5f, 87, 25.5f, 92.5f, 26, 95, 23.5f);
                float[] at = {50, 8.5f, 4, 35.5f, 14.5f, 2.9f, 42.5f, 12.8f, 2.9f, 57.5f, 12.8f, 2.9f, 64.5f, 14.5f, 2.9f};
                for (int i = 0; i < at.length; i += 3) {
                    Path q = new Path();
                    q.addCircle(at[i], at[i + 1], at[i + 2], Path.Direction.CW);
                    Stuff.carved(px, size, size, q, size / 100f, color, gloss, at[i + 2]);
                }
            }
            default -> {
                Stuff.turned(px, size, color, gloss, 14.5f, 3, 16.5f, 10, 20, 14.8f, 23, 14, 31, 9.8f, 37, 8.6f, 39, 14.5f, 42, 14.5f, 44, 9, 58, 8.8f, 71, 13,
                    78, 18.5f, 81, 22.5f, 84, 23, 87, 26, 92.5f, 26.5f, 95, 24);
                Path q = new Path();
                q.addRoundRect(47.6f, 1.5f, 52.4f, 17, 1.4f, 1.4f, Path.Direction.CW);
                q.addRoundRect(43.4f, 5, 56.6f, 9.8f, 1.4f, 1.4f, Path.Direction.CW);
                Stuff.carved(px, size, size, q, size / 100f, color, gloss, 2.4f);
            }
        }
        return Stuff.of(px, size, size);
    }

    private void draw(Canvas c, char k, float x, float y, float up, float seen, float tip) {
        int i = NAMES.indexOf(k);
        if (i < 0) return;
        float s = one * (1 + .16f * up), h = one * .30f * up;
        Stuff.shadow(c, x + one * (.10f + .16f * up), y + one * (.33f + .10f * up), one * (.42f + .1f * up), one * (.17f + .08f * up), (.62f - .2f * up) * seen);
        p.setColor(-1);
        p.setAlpha((int) (255 * seen));
        c.save();
        if (tip > 0) c.rotate(tip, x + s * .24f, y + s * .42f);
        c.drawBitmap(pieces[i], null, new RectF(x - s / 2, y - s / 2 - h - one * .02f, x + s / 2, y + s / 2 - h - one * .02f), p);
        c.restore();
        p.setAlpha(255);
    }

    // -- the game

    private void read(JSONObject v) {
        board = v.optString("board").toCharArray();
        String[] all = v.optString("can").split(" ");
        can = new int[all[0].isEmpty() ? 0 : all.length][];
        for (int i = 0; i < can.length; i++) can[i] = Games.numbers(all[i]);
        last = Games.numbers(v.optString("last"));
        check = v.optString("check").isEmpty() ? NONE : Integer.parseInt(v.optString("check"));
        gone_ = '.';
        rook = NONE;
        way = new int[0];
    }

    @Override void rest() {
        boolean was = over;
        read(v);
        sent = becomes = chosen = NONE;
        over = e.optString("why").equals("mate") && Games.over(e);
        if (!over) fall.set(0);
        else if (was || !live) fall.set(1);
        else fall.to = 1;
        if (!turn()) offer = false;
        changed.run();
    }

    @Override boolean shown(Step s) { return s.move.length != 3 || s.mine && sent == s.move[0] * 64 + s.move[1]; }

    @Override void go(Step s) {
        read(s.before);
        fall.set(0);
        play(s.move[0], s.move[1], s.move[2] & 127);
    }

    private void play(int a, int b, int with) {
        this.with = with;
        chosen = becomes = NONE;
        check = NONE;
        last = new int[] {a, b};
        char k = board[a];
        gone_ = board[b];
        goneAt = b;
        if ((k == 'P' || k == 'p') && a % 8 != b % 8 && board[b] == '.') {
            // Taken in passing.
            goneAt = a / 8 * 8 + b % 8;
            gone_ = board[goneAt];
            board[goneAt] = '.';
        }
        if ((k == 'K' || k == 'k') && Math.abs(a % 8 - b % 8) == 2) {
            rook = a / 8 * 8 + (b > a ? 7 : 0);
            rookTo = (a + b) / 2;
        }
        send(new int[] {a, b});
    }

    @Override void arrived(int[] w) {
        char k = board[w[0]];
        boolean took = gone_ != '.';
        board[w[0]] = '.';
        board[w[1]] = with == 0 ? k : NAMES.charAt((with - 1) + (Character.isUpperCase(k) ? 0 : 6));
        if (rook != NONE) {
            board[rookTo] = board[rook];
            board[rook] = '.';
            rook = NONE;
        }
        gone_ = '.';
        sound(Tones.WOOD, took ? .9f : .6f, took ? .82f : 1);
        feel(took);
        ended();
    }

    @Override boolean can(int s) {
        if (becomes != NONE) return false;
        for (int[] m : can) if (m[0] == s) return true;
        return false;
    }

    @Override void picked(int s) { chosen = s; }

    @Override void drop(int s, boolean dragged) {
        if (chosen == NONE || s == NONE) return;
        int[] found = null;
        for (int[] m : can) if (m[0] == chosen && m[1] == s) found = m;
        if (found == null) {
            if (!dragged) chosen = NONE;
            return;
        }
        if (found[2] != 0) {
            becomes = s;
            comes = chosen;
            return;
        }
        commit(found[0], found[1], 0, dragged);
    }

    private void commit(int a, int b, int with, boolean there) {
        sent = a * 64 + b;
        String m = Games.hex(a, b, with | (offer ? 128 : 0));
        offer = false;
        play(a, b, with);
        if (there) along = 1; // the finger brought it already
        out.accept(m);
        changed.run();
    }

    @Override boolean tick(float dt) {
        // Both parts have to run.
        return super.tick(dt) | fall.tick(dt);
    }

    @Override public boolean onTouchEvent(MotionEvent m) {
        if (sent != NONE) return true;
        if (becomes == NONE || !turn()) return super.onTouchEvent(m);
        if (m.getActionMasked() == MotionEvent.ACTION_UP) {
            performClick();
            for (int i = 0; i < 4; i++) {
                if (!choice(i).contains(m.getX(), m.getY())) continue;
                commit(comes, becomes, 5 - i, false);
                return true;
            }
            becomes = chosen = NONE;
            wake();
        }
        return true;
    }

    private RectF choice(int i) {
        float w = one * 1.32f, x = clamp(cx(becomes) - w * 2, edge, getWidth() - edge - w * 4) + i * w, y = cy(becomes) + one * .62f;
        return new RectF(x, y, x + w, y + w);
    }

    // -- drawing

    @Override void paint(Canvas c) {
        if (pieces == null || board.length < 64) return;
        c.drawBitmap(super.board, 0, top, null);
        for (int s : last) tint(c, s, dark ? 0xffe3c878 : 0xfff0c94a, dark ? .24f : .36f);
        if (chosen != NONE) tint(c, chosen, dark ? 0xffe3c878 : 0xfff0c94a, .38f);
        if (check != NONE) {
            p.setShader(new android.graphics.RadialGradient(cx(check), cy(check), one * .62f, new int[] {0xe6d6392d, 0x99d6392d, 0x00d6392d},
                new float[] {0, .5f, 1}, android.graphics.Shader.TileMode.CLAMP));
            p.setColor(-1);
            c.drawCircle(cx(check), cy(check), one * .62f, p);
            p.setShader(null);
        }
        if (chosen != NONE && turn() && way.length == 0)
            for (int[] m : can) if (m[0] == chosen && m[2] != 4 && m[2] != 3 && m[2] != 2) spot(c, m[1], board[m[1]] != '.');
        boolean flip = flipped();
        for (int n = 0; n < 64; n++) {
            int i = flip ? 63 - n : n;
            boolean moves = way.length > 0 && i == way[0] || i == rook && way.length > 0 || i == goneAt && gone_ != '.' || becomes != NONE && i == comes;
            if (board[i] == '.' || moves || i == from && held() || comes != NONE && i == becomes) continue;
            boolean falls = over && i == check;
            draw(c, board[i], cx(i), cy(i), i == from ? lift.at * .5f : 0, 1, falls ? 78 * Math.min(1.04f, fall.at) : 0);
        }
        if (gone_ != '.') draw(c, gone_, cx(goneAt), cy(goneAt), 0, 1 - smooth(along * 2.2f - 1.2f), 0);
        if (way.length > 0) {
            if (rook != NONE) draw(c, board[rook], mix(cx(rook), cx(rookTo), part()), cy(rook), (float) Math.sin(Math.PI * part()) * .8f, 1, 0);
            draw(c, board[way[0]], wayX(), wayY(), (float) Math.sin(Math.PI * part()) * .45f, 1, 0);
        }
        if (becomes != NONE) {
            draw(c, board[comes], cx(becomes), cy(becomes), 0, 1, 0);
            RectF a = choice(0), b = choice(3);
            RectF box = new RectF(a.left, a.top, b.right, b.bottom);
            Stuff.shadow(c, box.centerX(), box.centerY() + 6 * d, box.width() * .62f, box.height() * .8f, .5f);
            p.setColor(color(R.color.main));
            c.drawRoundRect(box, 18 * d, 18 * d, p);
            for (int i = 0; i < 4; i++) {
                RectF o = choice(i);
                draw(c, NAMES.charAt(4 - i + (mine() ? 0 : 6)), o.centerX(), o.centerY(), 0, 1, 0);
            }
        }
        if (from != NONE && held()) {
            int s = square(fx, fy);
            if (s != NONE && s != from) for (int[] m : can) if (m[0] == from && m[1] == s) {
                tint(c, s, -1, .10f);
                break;
            }
            draw(c, board[from], fx, fy - one * .35f, 1, 1, 0);
        }
        if (live) {
            taken(c, true);
            taken(c, false);
        }
    }

    /** What each side has taken, and by how much it is ahead. */
    private void taken(Canvas c, boolean ours) {
        int[] full = {8, 2, 2, 2, 1, 1}, left = new int[12];
        for (char k : board) if (k != '.') left[NAMES.indexOf(k)]++;
        int mine = mine() ? 0 : 6, theirs = 6 - mine, lead = 0;
        for (int i = 0; i < 6; i++) lead += (left[mine + i] - left[theirs + i]) * WORTH[i];
        int whose = ours ? theirs : mine;
        // A pawn that became something else was not taken.
        for (int i = 1; i < 5; i++) left[whose] += Math.max(0, left[whose + i] - full[i]);
        float s = top * .74f, x = edge * .6f, y = ours ? top + getWidth() + top * .14f : top * .10f;
        p.setColor(-1);
        for (int i = 4; i >= 0; i--) {
            int n = full[i] - left[whose + i];
            for (int k = 0; k < n; k++) {
                c.drawBitmap(pieces[whose + i], null, new RectF(x, y, x + s, y + s), p);
                x += s * (k == n - 1 ? .66f : .36f);
            }
        }
        if (ours ? lead > 0 : lead < 0) {
            p.setColor(color(R.color.mid));
            p.setTextSize(15 * d);
            c.drawText("+" + Math.abs(lead), x + s * .4f, y + s * .5f + 5.4f * d, p);
        }
    }

    @Override void tools(Consumer<View> row) {
        if (!turn() || sent != NONE) return;
        if (v.optString("offered").equals("1")) {
            row.accept(Look.pill(on, Look.FULL, "Accept the draw", () -> out.accept("ff")));
            return;
        }
        if (Math.max(last.length, 0) == 0) return;
        row.accept(Look.pill(on, Look.SOFT, offer ? "Offer a draw with your move" : "Offer a draw", () -> {
            offer = !offer;
            changed.run();
        }));
    }

    @Override String say() {
        String[] names = {"pawn", "knight", "bishop", "rook", "queen", "king"};
        StringBuilder s = new StringBuilder();
        for (int black = 0; black < 2; black++) {
            s.append(black == 0 ? "White: " : " Black: ");
            for (int k = 5; k >= 0; k--)
                for (int i = 0; i < board.length; i++)
                    if (board[i] == NAMES.charAt(k + 6 * black)) s.append(names[k]).append(' ').append((char) ('a' + i % 8)).append(8 - i / 8).append(", ");
        }
        return s.toString();
    }
}
