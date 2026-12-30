package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.MotionEvent;
import java.util.ArrayList;
import org.avilalabs.allodialmessages.Nodes.Node;

/** Word hunt: sixteen letters, and a finger that goes from one to the next. */
final class HuntView extends WordView {
    private static final float TILE = .212f, STEP = .237f;
    private final ArrayList<Integer> path = new ArrayList<>();
    private final Spring[] up = new Spring[16];
    private final Path line = new Path();
    private boolean down;
    /** For how long the last path still shows what came of it. */
    private float hold;
    private int came;

    HuntView(MainActivity on) {
        super(on);
        for (int i = 0; i < 16; i++) up[i] = new Spring(700, 38);
    }

    @Override int shapes() { return 1; }

    @Override float tileSize(float side) { return side * TILE; }

    @Override void dealt() { }

    private static float mid(int k) { return .5f + (k - 1.5f) * STEP; }

    @Override void clear() {
        path.clear();
        hold = 0;
        down = false;
        for (Spring s : up) s.to = 0;
    }

    private String word() {
        StringBuilder s = new StringBuilder();
        for (int i : path) s.append(letters.charAt(i));
        return s.toString();
    }

    @Override String making() { return hold > 0 ? "" : word(); }

    private static boolean beside(int a, int b) {
        return a != b && Math.abs(a % 4 - b % 4) < 2 && Math.abs(a / 4 - b / 4) < 2;
    }

    private boolean step(int i) {
        int k = path.size();
        if (k > 1 && path.get(k - 2) == i) {
            // Back over the last one takes it out again.
            up[path.remove(k - 1)].to = 0;
            sound(Tones.TABLE, .28f, .85f);
            feel(false);
            return true;
        }
        if (path.contains(i) || k > 0 && !beside(path.get(k - 1), i)) return false;
        path.add(i);
        up[i].to = 1;
        sound(Tones.TABLE, .38f, .92f + .055f * path.size());
        feel(false);
        return true;
    }

    private void enter() {
        String w = word();
        down = false;
        if (w.length() < 3) {
            clear();
            return;
        }
        came = judge(w);
        int last = path.get(path.size() - 1);
        tell(w, mid(last % 4) * side, mid(last / 4) * side);
        hold = came == NEW ? .3f : .38f;
    }

    private float lastX, lastY;

    @Override boolean touch(int action, float px, float py) {
        float a = px / side, b = py / side;
        switch (action) {
            case MotionEvent.ACTION_DOWN -> {
                clear();
                down = true;
                lastX = a;
                lastY = b;
                over(a, b, STEP * .5f);
            }
            case MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP -> {
                if (!down) return false;
                // A quick finger jumps, so the way between is walked too.
                float far = (float) Math.hypot(a - lastX, b - lastY);
                int parts = Math.max(1, (int) Math.ceil(far / .03f));
                for (int i = 1; i <= parts; i++) over(mix(lastX, a, (float) i / parts), mix(lastY, b, (float) i / parts), STEP * .4f);
                lastX = a;
                lastY = b;
                if (action == MotionEvent.ACTION_UP) enter();
            }
            case MotionEvent.ACTION_CANCEL -> clear();
            default -> { return false; }
        }
        return true;
    }

    /** The letter under a place. It is round there, so that a slanted way doesn't touch the ones beside it. */
    private void over(float a, float b, float near) {
        int x = Math.round((a - .5f) / STEP + 1.5f), y = Math.round((b - .5f) / STEP + 1.5f);
        if (x < 0 || y < 0 || x > 3 || y > 3) return;
        if (Math.hypot(mid(x) - a, mid(y) - b) < near) step(x + 4 * y);
    }

    @Override void close() {
        if (path.size() > 2 && hold == 0 && judge(word()) == NEW) enter();
        else if (hold == 0) clear();
    }

    @Override boolean moves(float dt) {
        boolean more = false;
        for (Spring s : up) more |= s.tick(dt);
        if (hold > 0) {
            hold -= real;
            if (hold <= 0) clear();
            more = true;
        }
        return more;
    }

    private String way = "";
    private int[] steps = {};

    @Override boolean trace(String word, float t) {
        if (!way.equals(word)) {
            way = word;
            steps = find(word);
        }
        if (steps.length == 0) return false;
        int many = Math.min(steps.length, 1 + (int) (t / .19f));
        while (path.size() < many) {
            path.add(steps[path.size()]);
            up[path.get(path.size() - 1)].to = 1;
        }
        boolean more = t < steps.length * .19f + .9f;
        if (!more) way = "";
        return more;
    }

    private int[] find(String word) {
        for (int i = 0; i < 16; i++) {
            int[] all = new int[word.length()];
            if (find(word, 0, i, all)) return all;
        }
        return new int[0];
    }

    private boolean find(String word, int k, int i, int[] all) {
        if (letters.charAt(i) != word.charAt(k)) return false;
        for (int j = 0; j < k; j++) if (all[j] == i) return false;
        all[k] = i;
        if (k + 1 == word.length()) return true;
        for (int j = 0; j < 16; j++) if (beside(i, j) && find(word, k + 1, j, all)) return true;
        return false;
    }

    @Override void letters(Canvas c) {
        float s = TILE * side;
        // On the way it shows whether it is a word already. At the end of a way that is drawn for somebody it is one.
        boolean whole = !live || !alone();
        int k = path.isEmpty() ? NOTHING : hold > 0 ? came : whole ? path.size() == steps.length ? NEW : NOTHING : judge(word());
        int look = k == NEW ? Letters.GOOD : k == AGAIN ? Letters.OLD : Letters.SOFT;
        float shake = hold > 0 && came != NEW && Look.moves() ? (float) Math.sin(hold * 46) * side * .012f * clamp(hold / .36f, 0, 1) : 0;
        for (int i = 0; i < 16; i++) {
            float x = mid(i % 4) * side, y = mid(i / 4) * side, turn = turned(i);
            if (letters.isEmpty() || turn < 1) {
                tiles.single(c, letters.isEmpty() ? ' ' : letters.charAt(i), x, y, s, Letters.PLAIN, 0, turn);
                continue;
            }
            tiles.shape(c, Letters.SINGLE, x + (path.contains(i) ? shake : 0), y, s, path.contains(i) ? look : Letters.PLAIN, up[i].at * .55f, 1);
        }
        if (path.size() > 1) {
            line.rewind();
            for (int j = 0; j < path.size(); j++) {
                float x = mid(path.get(j) % 4) * side + shake, y = (mid(path.get(j) / 4) - TILE * .07f) * side;
                if (j == 0) line.moveTo(x, y);
                else line.lineTo(x, y);
            }
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeJoin(Paint.Join.ROUND);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeWidth(side * .034f);
            p.setColor(k == NEW ? 0x73ffffff : 0x59106048);
            c.drawPath(line, p);
            p.setStyle(Paint.Style.FILL);
        }
        if (letters.isEmpty()) return;
        for (int i = 0; i < 16; i++) if (turned(i) >= 1) {
            boolean in = path.contains(i);
            tiles.letter(c, letters.charAt(i), mid(i % 4) * side + (in ? shake : 0), mid(i / 4) * side, s, in ? look : Letters.PLAIN,
                up[i].at * .55f, 1);
        }
    }

    @Override String hint() { return "Drag from letter to letter in any direction."; }

    @Override void nodes(ArrayList<Node> to) {
        for (int i = 0; i < 16; i++) {
            int k = i;
            to.add(new Node(at(mid(i % 4) * side, mid(i / 4) * side, TILE * side), Character.toUpperCase(letters.charAt(i)) + ", row "
                + (i / 4 + 1) + ", column " + (i % 4 + 1) + (path.contains(i) ? ", in the word" : ""), () -> {
                    if (hold > 0) clear();
                    // The last letter once more says that the word is whole.
                    if (!path.isEmpty() && path.get(path.size() - 1) == k) enter();
                    else if (!step(k)) {
                        clear();
                        step(k);
                    }
                }));
        }
    }
}
