package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.view.MotionEvent;
import java.util.ArrayList;
import org.avilalabs.allodialmessages.Nodes.Node;

/** Anagrams: six or seven letters, which go up into a row when they are tapped. */
final class AnagramView extends WordView {
    /** All of it in parts of the side of the felt. */
    private static final float TILE = .21f, GAP = .024f, BUTTON = .865f;
    /** None until the game is known. The board may be drawn before that. */
    private int n;
    private Spring[] x = {}, y = {}, small = {};
    /** Where each letter lies when it isn't in the row, and which ones are in the row. */
    private int[] home = {};
    private final ArrayList<Integer> row = new ArrayList<>();
    /** For how long the row still shows what came of it. */
    private float hold;
    private int came;
    private final java.util.Random chance = new java.util.Random();

    AnagramView(MainActivity on) { super(on); }

    @Override int shapes() { return 1; }

    @Override float tileSize(float side) { return side * TILE; }

    private float slot() { return Math.min(.145f, (.94f - (n - 1) * .012f) / n); }

    @Override void dealt() {
        n = letters.isEmpty() ? e.optInt("game") == Games.SEVEN ? 7 : 6 : letters.length();
        x = new Spring[n];
        y = new Spring[n];
        small = new Spring[n];
        home = new int[n];
        row.clear();
        for (int i = 0; i < n; i++) {
            home[i] = i;
            x[i] = new Spring(420, 33);
            y[i] = new Spring(420, 33);
            small[i] = new Spring(420, 36);
            aim(i);
            x[i].set(x[i].to);
            y[i].set(y[i].to);
            small[i].set(1);
        }
    }

    private float homeX(int k) {
        int first = (n + 1) / 2, in = k < first ? first : n - first, at = k < first ? k : k - first;
        return .5f + (at - (in - 1) / 2f) * (TILE + GAP);
    }

    /** In a small drawing and at the end there are no buttons, so everything lies a little lower. */
    private float homeY(int k) { return (k < (n + 1) / 2 ? .375f : .375f + TILE + GAP) + (buttons() ? 0 : .09f); }

    private float slotX(int k) { return .5f + (k - (n - 1) / 2f) * (slot() + .012f); }

    private float slotY() { return buttons() ? .125f : .165f; }

    /** Before it begins there is already room for them. */
    private boolean buttons() { return live && !over() && (alone() || phase.equals("ready") || phase.equals("mix")); }

    private void aim(int i) {
        int k = row.indexOf(i);
        x[i].to = k < 0 ? homeX(home[i]) : slotX(k);
        y[i].to = k < 0 ? homeY(home[i]) : slotY();
        small[i].to = k < 0 ? 1 : slot() * .97f / TILE;
    }

    private void aim() { for (int i = 0; i < n; i++) aim(i); }

    @Override void clear() {
        row.clear();
        hold = 0;
        aim();
    }

    private String word() {
        StringBuilder s = new StringBuilder();
        for (int i : row) s.append(letters.charAt(i));
        return s.toString();
    }

    private void put(int i) {
        if (hold > 0) clear();
        int k = row.indexOf(i);
        if (k >= 0) row.remove(k);
        else row.add(i);
        sound(Tones.TABLE, .4f, k >= 0 ? .85f : .95f + .06f * row.size());
        feel(false);
        aim();
    }

    private void enter() {
        if (hold > 0 || row.size() < 3) {
            clear();
            return;
        }
        String w = word();
        came = judge(w);
        tell(w, .5f * side, slotY() * side);
        hold = came == NEW ? .26f : .4f;
    }

    private void shuffle() {
        if (hold > 0) clear();
        int[] was = home.clone();
        for (int t = 0; t < 8 && java.util.Arrays.equals(was, home); t++) for (int i = n - 1; i > 0; i--) {
            int k = chance.nextInt(i + 1), a = home[i];
            home[i] = home[k];
            home[k] = a;
        }
        sound(Tones.WHOOSH, .3f, 1.3f);
        feel(false);
        aim();
    }

    @Override boolean touch(int action, float px, float py) {
        if (action != MotionEvent.ACTION_DOWN && action != MotionEvent.ACTION_POINTER_DOWN) return false;
        float a = px / side, b = py / side;
        if (b > BUTTON - .085f) {
            if (a < .37f) shuffle();
            else enter();
            return true;
        }
        // A quick player doesn't wait until the last word has gone back.
        if (hold > 0) clear();
        int best = -1;
        float near = TILE * .66f;
        for (int i = 0; i < n; i++) {
            // Where it goes counts, not where it still is.
            float r = Math.max(Math.abs(x[i].to - a), Math.abs(y[i].to - b)) / small[i].to;
            if (r < near) {
                near = r;
                best = i;
            }
        }
        if (best >= 0) put(best);
        return best >= 0;
    }

    @Override void close() {
        if (hold == 0 && judge(word()) == NEW) enter();
    }

    @Override boolean moves(float dt) {
        boolean more = false;
        for (int i = 0; i < n; i++) more |= x[i].tick(dt) | y[i].tick(dt) | small[i].tick(dt);
        if (hold > 0) {
            hold -= real;
            if (hold <= 0) clear();
            more = true;
        }
        return more;
    }

    @Override boolean trace(String word, float t) {
        int many = Math.min(word.length(), (int) (t / .17f));
        while (row.size() < many) {
            char c = word.charAt(row.size());
            int i = 0;
            while (i < n && (letters.charAt(i) != c || row.contains(i))) i++;
            if (i == n) return false;
            row.add(i);
            aim();
        }
        came = NEW;
        shine = many == word.length() && t > word.length() * .17f + .25f;
        boolean more = t < word.length() * .17f + 1.1f;
        if (!more) shine = false;
        return more;
    }

    private boolean shine;

    @Override void letters(Canvas c) {
        float z = slot() * side;
        for (int k = 0; k < n; k++) Letters.well(c, p, slotX(k) * side, slotY() * side, z, z * .17f, dark);
        float shake = hold > 0 && came != NEW && Look.moves() ? (float) Math.sin(hold * 46) * side * .014f * clamp(hold / .36f, 0, 1) : 0;
        for (int i = 0; i < n; i++) {
            boolean in = row.contains(i);
            int look = in && (hold > 0 && came == NEW || shine) ? Letters.GOOD : in && hold > 0 && came == AGAIN ? Letters.OLD : Letters.PLAIN;
            // It is highest in the middle of its way.
            float far = Math.min(1, Math.abs(y[i].to - y[i].at) * 6);
            tiles.single(c, letters.isEmpty() ? ' ' : letters.charAt(i), x[i].at * side + (in ? shake : 0), y[i].at * side,
                TILE * side * small[i].at, look, far, turned(i));
        }
        if (!live || !alone()) return;
        boolean ready = row.size() >= 3 && hold <= 0;
        button(c, .045f, .355f, "Shuffle", 0x26ffffff, 0xffffffff);
        button(c, .385f, .955f, "Enter", ready ? Letters.color(Letters.PLAIN, dark) : 0x26ffffff, ready ? 0xff1c2a25 : 0x99ffffff);
    }

    private void button(Canvas c, float a, float b, String s, int back, int ink) {
        float r = .062f * side, y = BUTTON * side;
        p.setColor(back);
        c.drawRoundRect(a * side, y - r, b * side, y + r, r, r, p);
        label(c, s, (a + b) / 2 * side, y, side * .046f, ink);
    }

    @Override String hint() { return "Tap the letters of a word, then Enter."; }

    @Override void nodes(ArrayList<Node> to) {
        for (int i = 0; i < n; i++) {
            int k = i;
            to.add(new Node(at(x[i].to * side, y[i].to * side, TILE * small[i].to * side), Character.toUpperCase(letters.charAt(i))
                + (row.contains(i) ? ", in the word" : ""), () -> put(k)));
        }
        to.add(new Node(at(.2f * side, BUTTON * side, .13f * side), "Shuffle", this::shuffle));
        to.add(new Node(at(.67f * side, BUTTON * side, .13f * side), "Enter " + word(), this::enter));
    }
}
