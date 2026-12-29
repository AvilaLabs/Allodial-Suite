package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityNodeProvider;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import org.avilalabs.allodialmessages.Nodes.Node;
import org.json.JSONObject;

/**
 * Draw and guess: a sheet of paper, and under it the colors or the letters. Whoever guesses sees the drawing come to be as it was drawn.
 * Everything is measured in widths of the paper.
 */
final class SketchView extends GameView {
    private static final float HIGH = 1.46f;
    /** Colors, brushes, the row for the word, and the letters under it. */
    private static final float COLORS = 1.10f, BRUSHES = 1.265f, WORD = 1.09f, LETTERS = 1.235f, TILE = .128f, NEXT = .152f;
    /** No drawing takes longer than this to watch. */
    private static final float LONGEST = 9;
    private static final int REST = 0, TYPE = 1, JUDGE = 2, SHOW = 3;
    /** What was begun and not sent yet, and what was watched, for as long as the app runs. */
    private static final Map<String, Draft> DRAFTS = new HashMap<>();
    private static final Set<String> WATCHED = new HashSet<>();

    /** What is on the paper of whoever draws. */
    private static final class Draft {
        int thing = -1;
        String word = "";
        /** Several strokes may come from one line, and are taken back together. */
        final List<List<Strokes.Stroke>> lines = new ArrayList<>();
        int color, brush;

        List<Strokes.Stroke> all() {
            List<Strokes.Stroke> a = new ArrayList<>();
            lines.forEach(a::addAll);
            return a;
        }
    }

    /** One of the two drawings, and what came of it. */
    private record Drawing(List<Strokes.Stroke> ink, String word, String letters, String[] guesses, String found) {
        static final Drawing NONE = new Drawing(List.of(), "", "", new String[0], "");

        static Drawing of(JSONObject v, String who) {
            String g = v.optString(who + "_guesses");
            return new Drawing(Strokes.read(v.optString(who + "_ink")), up(v.optString(who + "_word")), up(v.optString(who + "_letters")),
                g.isEmpty() ? new String[0] : up(g).split(" "), v.optString(who + "_found"));
        }

        boolean there() { return !letters.isEmpty(); }
    }

    private String phase = "draw";
    /** Whether the drawing that it is about now is ours. */
    private boolean drawer;
    private String[] choices = {};
    private int parts;
    private Drawing ours = Drawing.NONE, theirs = Drawing.NONE;
    private Draft draft = new Draft();
    private Bitmap paper;
    private Letters tiles;
    private float s;
    private final RectF box = new RectF();

    /** The line under the finger. */
    private List<int[]> raw;
    private int[] flat = new int[256];
    private final Path line = new Path();
    private long from;
    /** What still has to go out, a move after the other, and how many there was room for when the last one went. */
    private final ArrayList<String> queue = new ArrayList<>();
    private int asked = -1, flying;

    /** How much of it has been watched, or everything. */
    private float played = Float.MAX_VALUE;
    private int heard;
    /** Which letters are in the row, and where all of them are. */
    private final ArrayList<Integer> row = new ArrayList<>();
    private Spring[] x = {}, y = {}, small = {};
    private String letters = "";
    private String sent = "";
    private int doing = REST;
    private float time;
    private String typed = "";
    private boolean right, last;
    private String was = "";

    SketchView(MainActivity on) { super(on); }

    @Override float high() { return HIGH; }

    @Override float cardHigh() { return 1; }

    @Override RectF core() { return new RectF(0, 0, getWidth(), getWidth()); }

    /** Watching is the game, so a touch doesn't end it. */
    @Override boolean quick() { return false; }

    private int sheet() { return dark ? 0xffe6e1d5 : 0xfffdfaf3; }

    @Override void fit(float w, float h) {
        int size = (int) w;
        s = w;
        paper = Stuff.kept("sketch-paper" + size + dark + live, () -> paper(size, sheet(), live ? 20 * d : 0));
        tiles = new Letters(on, dark, Math.max(8, Math.round(TILE * w)), 1, d);
    }

    private static Bitmap paper(int size, int color, float round) {
        int[] px = new int[size * size];
        float half = size / 2f;
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                float ex = Math.max(0, Math.abs(x + .5f - half) - half + round), ey = Math.max(0, Math.abs(y + .5f - half) - half + round);
                float a = round == 0 || ex == 0 || ey == 0 ? 1 : clamp(round - (float) Math.hypot(ex, ey) + .5f, 0, 1);
                if (a > 0) px[y * size + x] = Stuff.dot(color, .985f + .02f * Stuff.noise(x * .7f, y * .7f), 0, a);
            }
        }
        return Stuff.of(px, size, size);
    }

    // -- how it stands

    private static String up(String s) { return s.toUpperCase(Locale.ROOT); }

    private void read(JSONObject v) {
        phase = v.optString("phase", "draw");
        drawer = v.optString("drawer").equals("1");
        String c = v.optString("choices");
        choices = c.isEmpty() ? new String[0] : c.split(" ");
        parts = v.optInt("parts");
        ours = Drawing.of(v, "my");
        theirs = Drawing.of(v, "their");
        doing = REST;
        typed = "";
    }

    private String key() { return e.optString("id"); }

    @Override void rest() {
        read(v);
        sent = "";
        was = "";
        if (live && drawer && phase.equals("draw")) {
            draft = DRAFTS.computeIfAbsent(key(), k -> new Draft());
            send();
        } else {
            queue.clear();
            asked = -1;
            if (live) DRAFTS.remove(key());
            draft = new Draft();
        }
        if (!draws()) raw = null;
        deal(guessing() ? theirs.letters : "");
        String it = key() + phase;
        if (live && guessing() && WATCHED.add(it)) watch();
        else if (!guessing()) played = Float.MAX_VALUE;
        changed.run();
    }

    @Override void refused() {
        // Nothing goes out again by itself, but the drawing is still there.
        queue.clear();
        asked = -1;
        rest();
    }

    private boolean guessing() { return phase.equals("guess") && !drawer; }

    private void watch() {
        played = 0;
        heard = 0;
        wake();
    }

    private void deal(String now) {
        row.clear();
        if (now.equals(letters) && x.length == now.length()) {
            aim();
            return;
        }
        letters = now;
        int n = now.length();
        x = new Spring[n];
        y = new Spring[n];
        small = new Spring[n];
        for (int i = 0; i < n; i++) {
            x[i] = new Spring(420, 33);
            y[i] = new Spring(420, 33);
            small[i] = new Spring(420, 36);
        }
        aim();
        for (int i = 0; i < n; i++) {
            x[i].set(x[i].to);
            y[i].set(y[i].to);
            small[i].set(small[i].to);
        }
    }

    private void aim() {
        int n = theirs.word.length();
        for (int i = 0; i < x.length; i++) {
            int k = row.indexOf(i);
            x[i].to = k < 0 ? .5f + (i % 6 - 2.5f) * NEXT : slot(k, n);
            y[i].to = k < 0 ? LETTERS + i / 6 * NEXT : WORD;
            small[i].to = k < 0 ? 1 : wide(n) * .97f / TILE;
        }
    }

    private static float wide(int n) { return Math.min(.112f, .94f / Math.max(1, n) - .01f); }

    private static float slot(int k, int n) { return .5f + (k - (n - 1) / 2f) * (wide(n) + .01f); }

    // -- moves

    @Override boolean shown(Step st) {
        // A drawing isn't shown as a move. It is watched when it is there.
        return st.move[0] < 3 && !e.has("all");
    }

    @Override void go(Step st) {
        boolean own = st.mine && !sent.isEmpty() && sent.equals(Games.hex(st.move));
        ArrayList<Integer> there = new ArrayList<>(row);
        read(st.before);
        time = 0;
        if (st.move[0] < 3) {
            // In the list of games.
            Drawing now = Drawing.of(st.after, st.mine ? "my" : "their");
            if (st.mine) ours = now;
            else theirs = now;
            phase = "guess";
            drawer = st.mine;
            doing = SHOW;
            watch();
            return;
        }
        Drawing now = Drawing.of(st.after, drawer ? "my" : "their");
        was = now.word;
        right = now.found.equals("1");
        last = !now.found.isEmpty();
        StringBuilder w = new StringBuilder();
        for (int i = 1; i < st.move.length; i++) w.append((char) st.move[i]);
        typed = up(w.toString());
        if (own) {
            row.clear();
            row.addAll(there);
            judge();
        } else {
            row.clear();
            doing = TYPE;
        }
    }

    private void judge() {
        doing = JUDGE;
        time = 0;
        sound(right ? Tones.FOUND : Tones.NOPE, .7f, 1);
        feel(right);
        if (last || !drawer) announce(right ? "Yes, " + was.toLowerCase(Locale.ROOT) : last ? "No. It was " + was.toLowerCase(Locale.ROOT) : "No");
        wake();
    }

    private static final float EACH = .13f;

    @Override boolean tick(float dt) {
        boolean more = false;
        for (int i = 0; i < x.length; i++) more |= x[i].tick(dt) | y[i].tick(dt) | small[i].tick(dt);
        List<Strokes.Stroke> ink = watched();
        float all = Strokes.seconds(ink);
        if (played < all) {
            played = dt >= 1 ? all : played + dt * Math.max(1, all / LONGEST);
            int n = Strokes.begun(ink, played);
            if (n > heard) sound(Tones.PENCIL, .35f, .9f + .05f * (n % 4));
            heard = n;
            more = true;
        }
        if (doing == REST) return more;
        time += dt;
        if (doing == SHOW && played >= all) {
            doing = REST;
            ended();
        } else if (doing == TYPE && time > (typed.isEmpty() ? .1f : EACH * typed.length() + .25f)) judge();
        else if (doing == JUDGE && time > (last ? 1.6f : .55f)) {
            doing = REST;
            ended();
        }
        return true;
    }

    private List<Strokes.Stroke> watched() { return phase.equals("guess") ? (drawer ? ours : theirs).ink : List.of(); }

    // -- how it looks

    @Override void paint(Canvas c) {
        if (paper == null || tiles == null) return;
        p.setColor(-1);
        box.set(0, 0, s, s);
        c.drawBitmap(paper, null, box, p);
        if (phase.equals("over") && doing == REST) both(c);
        else if (phase.equals("guess") || doing != REST) {
            Drawing it = drawer ? ours : theirs;
            Strokes.draw(c, p, it.ink, 0, 0, s, sheet(), played);
            if (live) under(c, it);
        } else if (live && drawer) {
            if (draft.thing < 0) choose(c);
            else drawing(c);
        } else {
            // Until the next one is there, the last one hangs here.
            Drawing it = drawer ? theirs : ours;
            if (it.there()) Strokes.draw(c, p, it.ink, 0, 0, s, sheet(), Float.MAX_VALUE);
            else blank(c);
            if (live && it.there()) word(c, it.word, 1.0f, it.found.equals("1") ? Letters.GOOD : Letters.PLAIN, 0);
        }
    }

    private void text(Canvas c, String t, float x, float y, float size, int color) {
        p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(size * s);
        p.setColor(color);
        c.drawText(t, x * s, y * s - (p.ascent() + p.descent()) / 2, p);
        p.setTextAlign(Paint.Align.LEFT);
    }

    /** Nothing was drawn yet. */
    private void blank(Canvas c) {
        for (int i = 0; i < 3; i++) {
            p.setColor(0x3825282c);
            c.drawCircle((.42f + .08f * i) * s, .5f * s, .016f * s, p);
        }
    }

    /** Both of them side by side, once it is over. */
    private void both(Canvas c) {
        for (int i = 0; i < 2; i++) {
            Drawing it = i == 0 ? ours : theirs;
            float a = i == 0 ? .03f : .515f, side = .455f, b = .17f;
            Stuff.shadow(c, (a + side / 2 + .006f) * s, (b + side / 2 + .012f) * s, side * .54f * s, side * .54f * s, .28f);
            p.setColor(sheet());
            c.drawRect(a * s, b * s, (a + side) * s, (b + side) * s, p);
            Strokes.draw(c, p, it.ink, a * s, b * s, side * s, sheet(), Float.MAX_VALUE);
            boolean good = it.found.equals("1");
            text(c, it.word.toLowerCase(Locale.ROOT), a + side / 2, b + side + .075f, .055f, 0xff25282c);
            int n = it.guesses.length;
            text(c, !good ? "not found" : n == 1 ? "1 guess" : n + " guesses", a + side / 2, b + side + .14f, .036f, good ? 0xff1d7a64 : 0xff8c3a33);
        }
    }

    /** A word in the row under the paper. */
    private void word(Canvas c, String w, float up, int look, float shake) {
        int n = w.length();
        for (int k = 0; k < n; k++) {
            float z = wide(n) * s;
            if (w.charAt(k) == '?') Letters.well(c, p, slot(k, n) * s, WORD * s, z, z * .17f, dark);
            else tiles.single(c, w.charAt(k), slot(k, n) * s + shake, WORD * s, z, look, 0, up);
        }
    }

    private void under(Canvas c, Drawing it) {
        int n = it.word.length();
        boolean judged = doing == JUDGE;
        float shake = judged && !right && Look.moves() ? (float) Math.sin(time * 46) * s * .014f * clamp(1 - time / .4f, 0, 1) : 0;
        if (doing == SHOW) return;
        for (int k = 0; k < n; k++) Letters.well(c, p, slot(k, n) * s, WORD * s, wide(n) * s, wide(n) * s * .17f, dark);
        // What it was, once there is no guess left.
        if (judged && last && !right && time > .5f) word(c, was, clamp((time - .5f) / .3f, 0, 1), Letters.OLD, 0);
        else if (!typed.isEmpty() && row.isEmpty())
            some(c, typed.substring(0, judged ? typed.length() : Math.min(typed.length(), (int) (time / EACH))), n, judged && right ? Letters.GOOD : Letters.PLAIN, shake);
        else if (drawer) word(c, it.word, 1, Letters.PLAIN, 0);
        if (drawer) {
            text(c, it.guesses.length == 0 ? "" : "Tried: " + String.join(", ", it.guesses).toLowerCase(Locale.ROOT), .5f, LETTERS, .04f, color(R.color.dim));
            return;
        }
        for (int i = 0; i < x.length; i++) {
            boolean in = row.contains(i);
            if (in && judged && last && !right && time > .5f) continue;
            float far = Math.min(1, Math.abs(y[i].to - y[i].at) * 6);
            tiles.single(c, letters.charAt(i), x[i].at * s + (in ? shake : 0), y[i].at * s, TILE * s * small[i].at, in && judged && right ? Letters.GOOD : Letters.PLAIN, far, 1);
        }
    }

    /** As `word`, but the row has room for `n`. */
    private void some(Canvas c, String w, int n, int look, float shake) {
        for (int k = 0; k < Math.min(n, w.length()); k++) tiles.single(c, w.charAt(k), slot(k, n) * s + shake, WORD * s, wide(n) * s, look, 0, 1);
    }

    private RectF card(int i) { return new RectF(.17f * s, (.29f + .19f * i) * s, .83f * s, (.44f + .19f * i) * s); }

    private void choose(Canvas c) {
        text(c, "What do you want to draw?", .5f, .17f, .052f, 0xff25282c);
        for (int i = 0; i < choices.length; i++) {
            RectF o = card(i);
            p.setColor(0xff14624f);
            c.drawRoundRect(o, .045f * s, .045f * s, p);
            text(c, name(i), .5f, .365f + .19f * i, .062f, -1);
        }
        text(c, "The lower, the harder.", .5f, .90f, .036f, 0x9925282c);
    }

    private String name(int i) { return choices[i].substring(choices[i].indexOf('-') + 1); }

    private void drawing(Canvas c) {
        Strokes.draw(c, p, ours.ink, 0, 0, s, sheet(), Float.MAX_VALUE);
        Strokes.begin(c, p, 0, 0, s);
        for (List<Strokes.Stroke> l : draft.lines)
            for (Strokes.Stroke k : l) {
                Strokes.trace(line, k.at, k.at.length);
                Strokes.line(c, p, line, k.color, k.brush, sheet());
            }
        if (raw != null) {
            for (int i = 0; i < raw.size(); i++) {
                flat[2 * i] = raw.get(i)[0];
                flat[2 * i + 1] = raw.get(i)[1];
            }
            Strokes.trace(line, flat, 2 * raw.size());
            Strokes.line(c, p, line, draft.color, draft.brush, sheet());
        }
        Strokes.end(c, p);
        text(c, draft.word, .5f, .045f, .042f, 0x9925282c);
        for (int i = 0; i < Strokes.COLORS.length; i++) {
            float a = colorX(i) * s, b = COLORS * s, r = .037f * s;
            if (i == draft.color) {
                p.setColor(color(R.color.accent));
                c.drawCircle(a, b, r * 1.32f, p);
                p.setColor(color(R.color.main));
                c.drawCircle(a, b, r * 1.14f, p);
            }
            boolean rubs = i == Strokes.COLORS.length - 1;
            p.setColor(rubs ? sheet() : Strokes.COLORS[i]);
            c.drawCircle(a, b, r, p);
            if (!rubs) continue;
            p.setColor(0xffd98a93);
            c.save();
            c.rotate(-40, a, b);
            c.drawRoundRect(a - r * .58f, b - r * .34f, a + r * .58f, b + r * .34f, r * .14f, r * .14f, p);
            c.restore();
        }
        for (int i = 0; i < 3; i++) {
            float a = brushX(i) * s, b = BRUSHES * s;
            p.setColor(i == draft.brush ? color(R.color.on) : 0);
            c.drawCircle(a, b, .052f * s, p);
            p.setColor(color(R.color.ink));
            c.drawCircle(a, b, Strokes.BRUSHES[i] / 512 * s, p);
        }
        boolean some = !draft.lines.isEmpty();
        pill(c, .50f, .715f, "Clear", some);
        pill(c, .745f, .97f, "Undo", some);
    }

    private void pill(Canvas c, float a, float b, String t, boolean can) {
        float r = .05f * s;
        p.setColor(color(R.color.on));
        c.drawRoundRect(a * s, BRUSHES * s - r, b * s, BRUSHES * s + r, r, r, p);
        text(c, t, (a + b) / 2, BRUSHES, .042f, Stuff.clear(color(R.color.ink), can ? 1 : .35f));
    }

    private static float colorX(int i) { return .5f + (i - 4) * .109f; }

    private static float brushX(int i) { return .075f + i * .125f; }

    // -- drawing

    private boolean may() { return turn() && doing == REST && sent.isEmpty() && queue.isEmpty() && asked < 0; }

    private boolean picking() { return may() && drawer && phase.equals("draw") && draft.thing < 0 && choices.length > 0; }

    private boolean draws() { return may() && drawer && phase.equals("draw") && draft.thing >= 0; }

    private boolean guesses() { return may() && guessing(); }

    private void pick(int i) {
        if (!picking()) return;
        draft.word = name(i);
        draft.thing = Integer.parseInt(choices[i].substring(0, choices[i].indexOf('-')));
        sound(Tones.WOOD, .4f, 1);
        feel(false);
        changed.run();
        wake();
    }

    private void add(float px, float py) {
        int a = Math.round(clamp(px / s * 256 - .5f, 0, 255)), b = Math.round(clamp(py / s * 256 - .5f, 0, 255));
        int[] l = raw.isEmpty() ? null : raw.get(raw.size() - 1);
        if (l != null && Math.abs(l[0] - a) + Math.abs(l[1] - b) < 2) return;
        raw.add(new int[] {a, b});
        if (flat.length < 2 * raw.size()) flat = Arrays.copyOf(flat, 2 * flat.length);
    }

    private void lift(long now) {
        List<Strokes.Stroke> l = Strokes.of(draft.color, draft.brush, (now - from) / 1000f, raw);
        raw = null;
        draft.lines.add(l);
        if (Strokes.pack(draft.all()).size() > parts) {
            // No paper is endless.
            draft.lines.remove(l);
            sound(Tones.NOPE, .5f, 1);
        }
        changed.run();
    }

    private void undo(boolean all) {
        if (!draws() || draft.lines.isEmpty()) return;
        if (all) draft.lines.clear();
        else draft.lines.remove(draft.lines.size() - 1);
        sound(Tones.PENCIL, .3f, .8f);
        feel(false);
        changed.run();
        wake();
    }

    private void done() {
        if (!draws() || draft.lines.isEmpty() && ours.ink.isEmpty()) return;
        List<byte[]> all = Strokes.pack(draft.all());
        for (int i = 0; i < Math.max(1, all.size()); i++) {
            boolean end = i >= all.size() - 1;
            int[] head = end ? new int[] {2, draft.thing >> 8, draft.thing & 255} : new int[] {1};
            byte[] ink = all.isEmpty() ? new byte[0] : all.get(i);
            int[] m = Arrays.copyOf(head, head.length + ink.length);
            for (int k = 0; k < ink.length; k++) m[head.length + k] = ink[k] & 255;
            queue.add(Games.hex(m));
        }
        send();
        changed.run();
    }

    /** The next piece, once the one before it was taken. */
    private void send() {
        if (asked >= 0 && parts == asked) return;
        // What is in the game now isn't in the draft any more.
        if (asked >= 0) drop(flying);
        asked = -1;
        if (queue.isEmpty()) return;
        asked = parts;
        String m = queue.remove(0);
        flying = Strokes.read(m.substring(m.startsWith("01") ? 2 : 6)).size();
        out.accept(m);
    }

    private void drop(int strokes) {
        while (strokes > 0 && !draft.lines.isEmpty()) {
            List<Strokes.Stroke> l = draft.lines.get(0);
            int n = Math.min(strokes, l.size());
            draft.lines.set(0, new ArrayList<>(l.subList(n, l.size())));
            if (draft.lines.get(0).isEmpty()) draft.lines.remove(0);
            strokes -= n;
        }
    }

    // -- guessing

    private void put(int i) {
        if (!guesses()) return;
        int k = row.indexOf(i), n = theirs.word.length();
        if (k >= 0) row.remove(k);
        else if (row.size() < n) row.add(i);
        sound(Tones.TABLE, .4f, k >= 0 ? .85f : .95f + .06f * row.size());
        feel(false);
        aim();
        wake();
        if (row.size() < n) return;
        int[] m = new int[n + 1];
        m[0] = 3;
        StringBuilder w = new StringBuilder();
        for (int j = 0; j < n; j++) {
            char c = letters.charAt(row.get(j));
            w.append(c);
            m[j + 1] = Character.toLowerCase(c);
        }
        if (Arrays.asList(theirs.guesses).contains(w.toString())) {
            // That was wrong before, and costs nothing.
            sound(Tones.NOPE, .5f, 1);
            row.clear();
            aim();
            return;
        }
        sent = Games.hex(m);
        out.accept(sent);
        changed.run();
    }

    @Override void tools(Consumer<View> to) {
        if (draws()) {
            if (!draft.lines.isEmpty() || !ours.ink.isEmpty()) to.accept(Look.pill(on, Look.FULL, "Send the drawing", this::done));
            else to.accept(Look.pill(on, Look.SOFT, "Another word", () -> {
                if (!draws()) return;
                draft.thing = -1;
                changed.run();
                wake();
            }));
        } else if (guesses()) {
            to.accept(Look.pill(on, Look.SOFT, "Watch again", this::watch));
            to.accept(Look.pill(on, Look.SOFT, "Show the word", () -> {
                if (!guesses()) return;
                row.clear();
                aim();
                sent = Games.hex(4);
                out.accept(sent);
                changed.run();
            }));
        }
    }

    // -- the finger

    @Override public boolean onTouchEvent(MotionEvent m) {
        float px = m.getX(), py = m.getY(), a = px / s, b = py / s;
        if (raw != null) {
            switch (m.getActionMasked()) {
                case MotionEvent.ACTION_MOVE -> {
                    for (int i = 0; i < m.getHistorySize(); i++) add(m.getHistoricalX(i), m.getHistoricalY(i));
                    add(px, py);
                }
                case MotionEvent.ACTION_UP -> {
                    add(px, py);
                    lift(m.getEventTime());
                }
                case MotionEvent.ACTION_CANCEL -> raw = null;
                default -> { }
            }
            wake();
            return true;
        }
        if (m.getActionMasked() != MotionEvent.ACTION_DOWN || s == 0) return super.onTouchEvent(m);
        if (picking()) {
            for (int i = 0; i < choices.length; i++) if (card(i).contains(px, py)) pick(i);
            return true;
        }
        if (draws()) {
            getParent().requestDisallowInterceptTouchEvent(true);
            if (b < 1) {
                raw = new ArrayList<>();
                from = m.getEventTime();
                add(px, py);
                sound(Tones.PENCIL, .25f, 1);
            } else if (b < (COLORS + BRUSHES) / 2) ink(Math.round((a - .5f) / .109f) + 4);
            else if (a < .42f) brush(Math.round((a - .075f) / .125f));
            else undo(a < .73f);
            wake();
            return true;
        }
        if (guesses()) {
            int best = -1;
            float near = TILE * .62f;
            for (int i = 0; i < x.length; i++) {
                float r = Math.max(Math.abs(x[i].to - a), Math.abs(y[i].to - b)) / small[i].to;
                if (r < near) {
                    near = r;
                    best = i;
                }
            }
            if (best >= 0) put(best);
            return true;
        }
        return super.onTouchEvent(m);
    }

    private void ink(int i) {
        draft.color = Math.max(0, Math.min(Strokes.COLORS.length - 1, i));
        feel(false);
    }

    private void brush(int i) {
        if (i < 0 || i > 2) return;
        draft.brush = i;
        feel(false);
    }

    // -- in words

    private String name() { return who.isEmpty() ? "They" : who; }

    /** What came of the drawing before this one, or what there is to do. */
    static String more(JSONObject e, JSONObject v, String name) {
        boolean draw = v.optString("phase").equals("draw"), our = v.optString("drawer").equals("1"), turn = e.optBoolean("turn");
        if (!draw) {
            if (our) return name + " has to guess it.";
            String g = v.optString("their_guesses");
            int left = 5 - (g.isEmpty() ? 0 : g.split(" ").length);
            return left == 1 ? "What is it? This is your last guess." : "What is it? You have " + left + " guesses.";
        }
        String before = "";
        if (v.has("their_found")) before = v.optString("their_found").equals("1") ? "You found it. " : "It was: " + v.optString("their_word") + ". ";
        if (v.has("my_found")) before = v.optString("my_found").equals("1") ? name + " found your " + v.optString("my_word") + ". " : name + " didn't find your " + v.optString("my_word") + ". ";
        return before + (turn ? before.isEmpty() ? "Draw something for " + name + "." : "Now you draw." : name + " draws something for you.");
    }

    static String over(JSONObject v, String name) {
        return "You: " + needed(v, "their") + ". " + name + ": " + needed(v, "my") + ".";
    }

    private static String needed(JSONObject v, String whose) {
        if (!v.optString(whose + "_found").equals("1")) return "not found";
        int n = v.optString(whose + "_guesses").split(" ").length;
        return n == 1 ? "1 guess" : n + " guesses";
    }

    private final Nodes nodes = new Nodes(this, to -> {
        if (!live || s == 0) return;
        if (picking()) {
            for (int i = 0; i < choices.length; i++) {
                int k = i;
                to.add(new Node(card(i), "Draw: " + name(i), () -> pick(k)));
            }
            return;
        }
        to.add(new Node(new RectF(0, 0, s, s), guessing() ? who.isEmpty() ? "Their drawing" : "The drawing of " + who : "The paper", null));
        if (draws()) {
            for (int i = 0; i < Strokes.COLORS.length; i++) {
                int k = i;
                float r = .05f * s;
                to.add(new Node(new RectF(colorX(i) * s - r, COLORS * s - r, colorX(i) * s + r, COLORS * s + r), Strokes.NAMES[i] + (i == draft.color ? ", chosen" : ""), () -> {
                    ink(k);
                    wake();
                }));
            }
            String[] names = {"Thin brush", "Medium brush", "Thick brush"};
            for (int i = 0; i < 3; i++) {
                int k = i;
                float r = .055f * s;
                to.add(new Node(new RectF(brushX(i) * s - r, BRUSHES * s - r, brushX(i) * s + r, BRUSHES * s + r), names[i] + (i == draft.brush ? ", chosen" : ""), () -> {
                    brush(k);
                    wake();
                }));
            }
            float r = .05f * s;
            to.add(new Node(new RectF(.5f * s, BRUSHES * s - r, .715f * s, BRUSHES * s + r), "Clear", () -> undo(true)));
            to.add(new Node(new RectF(.745f * s, BRUSHES * s - r, .97f * s, BRUSHES * s + r), "Undo", () -> undo(false)));
        }
        if (!guessing()) return;
        int n = theirs.word.length();
        to.add(new Node(new RectF(0, (WORD - .06f) * s, s, (WORD + .06f) * s), row.isEmpty() ? "A word with " + n + " letters" : "So far: " + spelled() + ", of " + n, null));
        for (int i = 0; i < x.length; i++) {
            int k = i;
            float r = TILE / 2 * small[i].to * s;
            to.add(new Node(new RectF(x[i].to * s - r, y[i].to * s - r, x[i].to * s + r, y[i].to * s + r),
                letters.charAt(i) + (row.contains(i) ? ", in the word" : ""), () -> put(k)));
        }
    });

    private String spelled() {
        StringBuilder w = new StringBuilder();
        for (int i : row) w.append(w.length() == 0 ? "" : " ").append(letters.charAt(i));
        return w.toString();
    }

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return live ? nodes : null; }

    @Override protected boolean dispatchHoverEvent(MotionEvent m) { return live && nodes.hover(m) || super.dispatchHoverEvent(m); }

    @Override String say() {
        return switch (phase) {
            case "over" -> over(v, name());
            case "guess" -> drawer ? (who.isEmpty() ? "They guess" : who + " guesses") + " what you drew: " + ours.word.toLowerCase(Locale.ROOT) + "." : "You guess what " + (who.isEmpty() ? "they" : who) + " drew.";
            default -> drawer ? "You draw." : who.isEmpty() ? "They draw." : who + " draws.";
        };
    }
}
