package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.MotionEvent;
import java.util.ArrayList;
import java.util.HashSet;

/** Letter blocks: single letters and pairs, which are moved together into words, across and down. */
final class BlocksView extends WordView {
    private static final int SIDE = 8;
    private static final float EDGE = .028f, CELL = (1 - 2 * EDGE) / SIDE;

    private static final class Tile {
        String letters;
        boolean down;
        /** The square of its first letter, and the one where it lay in the beginning. */
        int at, first;
        final Spring x = new Spring(520, 36), y = new Spring(520, 36), up = new Spring(600, 36);
        /** How long ago it became part of something new. */
        float fresh = 9;
        boolean word;

        int kind() { return letters.length() == 1 ? Letters.SINGLE : down ? Letters.DOWN : Letters.ACROSS; }

        int square(int k) { return at + k * (down ? SIDE : 1); }

        void go(int to) {
            at = to;
            x.to = to % SIDE;
            y.to = to / SIDE;
        }
    }

    private final ArrayList<Tile> all = new ArrayList<>();
    private Tile held;
    /** From the finger to the tile, in squares, and where it would go. */
    private float offX, offY;
    private int aim = -1;
    private String way = "";

    BlocksView(MainActivity on) { super(on); }

    @Override int shapes() { return 3; }

    @Override float tileSize(float side) { return side * CELL; }

    @Override void dealt() {
        all.clear();
        held = null;
        way = "";
        for (String s : split(now.optString("tiles"))) {
            String[] part = s.split("-");
            Tile t = new Tile();
            t.letters = part[0];
            t.down = part[1].equals("1");
            t.first = Integer.parseInt(part[2]);
            t.go(t.first);
            t.x.set(t.x.to);
            t.y.set(t.y.to);
            all.add(t);
        }
    }

    @Override void clear() {
        drop();
        way = "";
        for (Tile t : all) {
            t.go(t.first);
            t.word = false;
            t.fresh = 9;
        }
    }

    private void drop() {
        if (held != null) held.up.to = 0;
        held = null;
        aim = -1;
    }

    private Tile[] squares(Tile without) {
        Tile[] on = new Tile[SIDE * SIDE];
        for (Tile t : all) if (t != without) for (int k = 0; k < t.letters.length(); k++) on[t.square(k)] = t;
        return on;
    }

    private static boolean fits(Tile t, int x, int y, Tile[] on) {
        int long_ = t.letters.length();
        if (x < 0 || y < 0 || x + (t.down ? 1 : long_) > SIDE || y + (t.down ? long_ : 1) > SIDE) return false;
        for (int k = 0; k < long_; k++) if (on[x + y * SIDE + k * (t.down ? SIDE : 1)] != null) return false;
        return true;
    }

    /** The free place nearest to where it is held, or the one that it came from. */
    private int place(Tile t, float x, float y) {
        Tile[] on = squares(t);
        int best = t.at;
        float near = 1.25f;
        for (int i = 0; i < SIDE * SIDE; i++) {
            float r = (float) Math.hypot(i % SIDE - x, i / SIDE - y);
            if (r < near && fits(t, i % SIDE, i / SIDE, on)) {
                near = r;
                best = i;
            }
        }
        return best;
    }

    @Override boolean touch(int action, float px, float py) {
        // The middle of the first square is 0.
        float x = (px / side - EDGE) / CELL - .5f, y = (py / side - EDGE) / CELL - .5f;
        switch (action) {
            case MotionEvent.ACTION_DOWN -> {
                drop();
                float near = .95f;
                for (Tile t : all) for (int k = 0; k < t.letters.length(); k++) {
                    int s = t.square(k);
                    float r = Math.max(Math.abs(s % SIDE - x), Math.abs(s / SIDE - y));
                    if (r >= near) continue;
                    near = r;
                    held = t;
                }
                if (held == null) return false;
                offX = held.x.to - x;
                offY = held.y.to - y;
                held.up.to = 1;
                aim = held.at;
                all.remove(held);
                all.add(held);
                sound(Tones.TABLE, .32f, 1.1f);
                feel(false);
            }
            case MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP -> {
                if (held == null) return false;
                held.x.to = clamp(x + offX, -.6f, SIDE - .4f);
                held.y.to = clamp(y + offY, -.6f, SIDE - .4f);
                // It stays under the finger, and only what is left of the way to it is soft.
                held.x.at += (held.x.to - held.x.at) * .6f;
                held.y.at += (held.y.to - held.y.at) * .6f;
                int a = place(held, held.x.to, held.y.to);
                if (a != aim) feel(false);
                aim = a;
                // The last bit of the way often comes only with the finger going up.
                if (action == MotionEvent.ACTION_UP) down();
            }
            case MotionEvent.ACTION_CANCEL -> {
                if (held != null) held.go(held.at);
                drop();
            }
            default -> { return false; }
        }
        return true;
    }

    private void down() {
        if (held == null) return;
        Tile t = held;
        t.go(aim);
        drop();
        sound(Tones.WOOD, .42f, 1.15f);
        feel(false);
        read(true);
    }

    /** All rows of three and more letters. The new words are told. */
    private void read(boolean tell) {
        Tile[] on = squares(null);
        for (Tile t : all) t.word = false;
        HashSet<String> told = new HashSet<>();
        for (int way = 0; way < 2; way++) for (int line = 0; line < SIDE; line++) {
            int from = 0;
            for (int k = 0; k <= SIDE; k++) {
                if (k < SIDE && on[square(way, line, k)] != null) continue;
                if (k - from >= 3) {
                    StringBuilder s = new StringBuilder();
                    for (int j = from; j < k; j++) s.append(letter(on, square(way, line, j)));
                    String w = s.toString();
                    int what = judge(w);
                    if (what != NOTHING) for (int j = from; j < k; j++) on[square(way, line, j)].word = true;
                    if (tell && what == NEW && told.add(w)) {
                        for (int j = from; j < k; j++) on[square(way, line, j)].fresh = 0;
                        float mid = (from + k) / 2f, across = line + .5f;
                        tell(w, (EDGE + (way == 0 ? mid : across) * CELL) * side, (EDGE + (way == 0 ? across : mid) * CELL) * side);
                    }
                }
                from = k + 1;
            }
        }
    }

    private static int square(int way, int line, int k) { return way == 0 ? line * SIDE + k : k * SIDE + line; }

    private static char letter(Tile[] on, int s) {
        Tile t = on[s];
        return t.letters.charAt(t.at == s ? 0 : 1);
    }

    @Override void close() { down(); }

    @Override boolean moves(float dt) {
        boolean more = false;
        for (Tile t : all) {
            more |= t.x.tick(dt) | t.y.tick(dt) | t.up.tick(dt);
            t.fresh += real;
            more |= t.fresh < 1;
        }
        return more;
    }

    // -- a word that is made for somebody

    @Override boolean trace(String word, float t) {
        if (!way.equals(word)) {
            clear();
            way = word;
            if (!lay(word)) return false;
        }
        boolean there = t > .55f;
        boolean more = t < 1.9f;
        for (Tile x : used) {
            x.word = there;
            if (there && x.fresh > 5) x.fresh = 0;
        }
        if (!more) way = "";
        return more;
    }

    private final ArrayList<Tile> used = new ArrayList<>();

    /** Moves the tiles of a word together in the middle, and what is in the way aside. */
    private boolean lay(String word) {
        for (int way = 0; way < 2; way++) {
            used.clear();
            int[] to = new int[word.length()];
            if (!pick(word, 0, way == 1, to)) continue;
            int from = (SIDE - word.length() + 1) / 2, line = 3;
            int start = way == 0 ? line * SIDE + from : from * SIDE + line, step = way == 0 ? 1 : SIDE, k = 0;
            Tile[] on = new Tile[SIDE * SIDE];
            for (int i = 0; i < used.size(); i++) {
                Tile t = used.get(i);
                boolean along = t.letters.length() == 2 && t.down == (way == 1);
                // Of a pair that lies the other way only one letter is in the word.
                int at = start + k * step - (along ? 0 : to[i] * (t.down ? SIDE : 1));
                t.go(at);
                for (int j = 0; j < t.letters.length(); j++) on[t.square(j)] = t;
                k += along ? 2 : 1;
            }
            for (Tile t : all) if (!used.contains(t)) {
                int best = -1;
                double near = 99;
                for (int s = 0; s < SIDE * SIDE; s++) {
                    double r = Math.hypot(s % SIDE - t.first % SIDE, s / SIDE - t.first / SIDE);
                    if (r < near && fits(t, s % SIDE, s / SIDE, on) && apart(t, s, on)) {
                        near = r;
                        best = s;
                    }
                }
                if (best < 0) continue;
                t.go(best);
                for (int j = 0; j < t.letters.length(); j++) on[t.square(j)] = t;
            }
            return true;
        }
        return false;
    }

    private static boolean apart(Tile t, int at, Tile[] on) {
        for (int k = 0; k < t.letters.length(); k++) {
            int s = at + k * (t.down ? SIDE : 1), x = s % SIDE, y = s / SIDE;
            if (x > 0 && on[s - 1] != null || x < SIDE - 1 && on[s + 1] != null || y > 0 && on[s - SIDE] != null
                || y < SIDE - 1 && on[s + SIDE] != null) return false;
        }
        return true;
    }

    private boolean pick(String word, int k, boolean down, int[] which) {
        if (k == word.length()) return true;
        for (Tile t : all) {
            if (used.contains(t)) continue;
            int i = used.size();
            if (t.letters.length() == 2 && t.down == down) {
                if (!word.startsWith(t.letters, k)) continue;
                used.add(t);
                if (pick(word, k + 2, down, which)) return true;
                used.remove(i);
            } else for (int j = 0; j < t.letters.length(); j++) {
                if (t.letters.charAt(j) != word.charAt(k)) continue;
                used.add(t);
                which[i] = j;
                if (pick(word, k + 1, down, which)) return true;
                used.remove(i);
            }
        }
        return false;
    }

    // -- drawing

    private float mid(float k) { return (EDGE + (k + .5f) * CELL) * side; }

    @Override void letters(Canvas c) {
        float s = CELL * side;
        for (int i = 0; i < SIDE * SIDE; i++) Letters.well(c, p, mid(i % SIDE), mid(i / SIDE), s * .9f, s * .17f, dark);
        if (all.isEmpty()) {
            // They aren't known yet, so they lie in a heap that says nothing.
            for (int i = 0; i < 11; i++) tiles.single(c, ' ', mid(i < 8 ? 2 + i % 4 : 2.5f + i % 4), mid(2.5f + i / 4), s, Letters.PLAIN, 0, 0);
            return;
        }
        if (held != null && aim >= 0) {
            p.setColor(0x4dffffff);
            float w = held.kind() == Letters.ACROSS ? 1 : 0, h = held.kind() == Letters.DOWN ? 1 : 0, r = s * .47f;
            c.drawRoundRect(mid(aim % SIDE) - r, mid(aim / SIDE) - r, mid(aim % SIDE + w) + r, mid(aim / SIDE + h) + r, s * .18f, s * .18f, p);
        }
        for (int i = 0; i < all.size(); i++) {
            Tile t = all.get(i);
            float in = turned(i), up = t.up.at + (1 - in) * 1.5f;
            if (in <= 0) continue;
            // A new word hops once.
            if (t.fresh < .3f && Look.moves()) up += .5f * (float) Math.sin(Math.PI * t.fresh / .3f);
            int look = !t.word || t == held ? Letters.PLAIN : t.fresh < .9f || !live || !alone() ? Letters.GOOD : Letters.SOFT;
            float x = mid(t.x.at), y = mid(t.y.at);
            tiles.shape(c, t.kind(), x, y, s, look, up, 1);
            tiles.letter(c, t.letters.charAt(0), x, y, s, look, up, 1);
            if (t.letters.length() > 1)
                tiles.letter(c, t.letters.charAt(1), x + (t.down ? 0 : s), y + (t.down ? s : 0), s, look, up, 1);
        }
        p.setStyle(Paint.Style.FILL);
    }

    @Override String hint() { return "Move the blocks together into words, across or down."; }

    @Override String say() {
        return phase.equals("play") ? super.say() + " The blocks have to be dragged on the screen." : super.say();
    }
}
