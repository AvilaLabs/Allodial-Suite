package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeProvider;
import android.widget.OverScroller;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;
import org.json.JSONObject;

/**
 * What the games against the clock have in common: the letters turn over, the clock runs, points fly to the score, and at the end the
 * two lists stand side by side. How the letters lie and how a word is made is up to each of them. All of them lie on a square of felt.
 */
abstract class WordView extends GameView {
    /** What a row of letters is worth. */
    static final int NOTHING = 0, NEW = 1, AGAIN = 2;
    private static final int LEAD = 1200;

    /** "mix" while the letters are drawn, then "ready", "play", "wait", "show" and "over". */
    String phase = "mix";
    /** From a to z, or nothing as long as they aren't told. */
    String letters = "";
    JSONObject now = new JSONObject();
    Letters tiles;
    /** The side of the felt when it is as large as it gets. */
    float side;
    private int[] worth = {};
    private final HashMap<String, Integer> words = new HashMap<>();
    final LinkedHashSet<String> found = new LinkedHashSet<>();
    private long began, time;
    private boolean closed;
    private float asked;
    /** 0 while it is played, and 1 when the felt is small and above the lists. */
    private final Spring small = new Spring(150, 22);
    private Bitmap felt;
    private final Paint t = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private int wght;
    private final float sp;

    WordView(MainActivity on) {
        super(on);
        t.setTypeface(on.getResources().getFont(R.font.inter));
        sp = d * Math.min(1.5f, on.getResources().getConfiguration().fontScale);
    }

    // -- what each of them does

    /** The letters came, or are gone. It is called before anything is drawn. */
    abstract void dealt();

    abstract int shapes();

    abstract float tileSize(float side);

    /** Draws the letters on the felt, which is `side` wide. */
    abstract void letters(Canvas c);

    /** Moves what lies on the felt. */
    abstract boolean moves(float dt);

    /** The finger, in places on the felt. True if it did something there. */
    abstract boolean touch(int action, float x, float y);

    /** The time is over: what was nearly done still counts. */
    abstract void close();

    /** Shows how a word is made, after so many seconds. True as long as there is more to see. */
    abstract boolean trace(String word, float t);

    /** Everything lies as in the beginning. */
    abstract void clear();

    /** What can be found with a screen reader: where it is, what it is, and what a tap does. */
    void nodes(ArrayList<Node> to) { }

    record Node(RectF at, String says, Runnable tap) { }

    // -- the size

    @Override boolean whole() { return true; }

    /** The clock doesn't wait for new tiles when the phone is turned. */
    @Override boolean scales() { return true; }

    /** Our name while a picture is made, which ends where the lists end. */
    private String me;

    @Override void picture(String me) {
        this.me = me;
        if (me == null) return;
        traced = null;
        clear();
        for (int i = 0; i < 9; i++) moves(1);
        scroll = 0;
        count = 1;
    }

    @Override float high() {
        if (getWidth() == 0) return 1;
        if (me == null || lying()) return getHeight() / (float) getWidth();
        RectF b = listBox();
        return (b.top + Math.min(b.height(), listHigh)) / getWidth();
    }

    @Override float cardHigh() { return 1; }

    @Override float margin() { return 0; }

    private float w() { return getWidth(); }

    private float h() { return getHeight(); }

    private boolean lying() { return live && w() > h() * 1.15f; }

    /** The width of everything that isn't the felt. */
    private float left() { return lying() ? felt(0).right + 24 * d : (w() - wide()) / 2; }

    private float wide() { return lying() ? w() - left() - 18 * d : Math.min(w() - 28 * d, 460 * d); }

    private float top() { return lying() ? sp * 92 : sp * 118; }

    private float full() {
        if (!live) return w();
        if (lying()) return Math.max(1, h() - 20 * d);
        return Math.max(1, Math.min(wide(), h() - top() - Math.max(foot, 150 * d)));
    }

    /** The felt while it is played (0) and above the lists (1). */
    private RectF felt(float s) {
        if (!live) return new RectF(0, 0, w(), w());
        float a = full(), b = lying() ? Math.min(a * .5f, 190 * d) : Math.min(wide() * .34f, 150 * d), z = mix(a, b, s);
        float x = lying() ? mix(18 * d, 18 * d + (columnWide() - b) / 2, s) : (w() - z) / 2, y = mix(lying() ? 6 * d : top(), 4 * d, s);
        return new RectF(x, y, x + z, y + z);
    }

    private float columnWide() { return Math.min(w() * .27f, 250 * d); }

    @Override RectF core() { return felt(small.at); }

    @Override void fit(float w, float h) {
        float s = full();
        Letters l = new Letters(on, dark, Math.max(8, Math.round(tileSize(s))), shapes(), d);
        Bitmap f = Letters.felt(Math.max(8, Math.round(s)), dark, live ? 24 * d : 0, d);
        on.main.post(() -> {
            felt = f;
            tiles = l;
            side = s;
            wake();
        });
    }

    float sp(float n) { return n * sp; }

    // -- the game

    boolean over() { return Games.over(e); }

    @Override boolean alone() { return phase.equals("play") && !over(); }

    boolean playing() { return live && alone() && !closed && System.currentTimeMillis() >= began - 200; }

    private void read(JSONObject v) {
        now = v;
        String was = phase, id = e.optString("id");
        phase = v.optString("phase", "mix");
        String l = v.optString("letters");
        if (!l.equals(letters) || !id.equals(lastId)) {
            letters = l;
            dealt();
            clear();
            flying.clear();
            said = "";
            found.clear();
            points = 0;
            closed = false;
            scroll = 0;
            list = null;
        }
        worth = Games.numbers(v.optString("worth"));
        time = v.optLong("time", 60000);
        if (phase.equals("play")) {
            began = Long.parseLong(v.optString("began", "0"));
            if (words.isEmpty() || !was.equals("play") || !id.equals(lastId)) {
                words.clear();
                for (String x : split(v.optString("words"))) words.put(x, worth(x.length()));
            }
            if (found.isEmpty()) {
                for (String x : split(v.optString("found"))) {
                    found.add(x);
                    points += worth(x.length());
                }
                shownPoints.set(points);
            }
        } else if (!words.isEmpty()) {
            words.clear();
            clear();
        }
        lastId = id;
    }

    private String lastId = "";
    private int points;
    private final Spring shownPoints = new Spring(90, 19);

    int worth(int long_) { return long_ < 3 || long_ - 3 >= worth.length ? 0 : worth[long_ - 3]; }

    static String[] split(String s) { return s.isEmpty() ? new String[0] : s.split(" "); }

    @Override void rest() {
        String was = phase;
        boolean same = e.optString("id").equals(lastId);
        read(v);
        demo = null;
        boolean lists = live && (phase.equals("wait") || phase.equals("show") || over()) && !letters.isEmpty();
        small.to = lists ? 1 : 0;
        if (!same || !Look.moves() || getWidth() == 0) small.set(small.to);
        if (over() && (!was.equals("over") || !same)) count = Look.moves() ? 0 : 1;
        if (live && !same) for (Spring g : new Spring[] {shownPoints}) g.set(points);
        list = null;
        changed.run();
    }

    // -- the little ones that play by themselves

    private String[] demo;
    private int demoAt;
    private float demoTime;

    /** There is nothing to watch in a round of somebody else, except in the drawings of the list of games. */
    @Override boolean shown(Step s) { return !e.has("all"); }

    @Override void go(Step s) {
        read(s.before);
        JSONObject all = e.optJSONObject("view");
        demo = split(all == null ? "" : all.optString("mine"));
        demoAt = 0;
        demoTime = 0;
        wake();
    }

    // -- words

    /** What a row of letters would be. */
    int judge(String word) { return !words.containsKey(word) ? NOTHING : found.contains(word) ? AGAIN : NEW; }

    /** Points on their way to the score. */
    private static final class Fly {
        String text;
        float x, y, at;
        int points;
    }

    private final ArrayList<Fly> flying = new ArrayList<>();
    /** What was said last over the felt, what it was, and how long ago. */
    private String said = "";
    private int what;
    private float ago, justFound = 9;

    /** A word is made, at a place on the felt. True if it counts. */
    boolean tell(String word, float x, float y) {
        int k = judge(word);
        said = word;
        what = k;
        ago = 0;
        if (k != NEW) {
            sound(Tones.NOPE, k == AGAIN ? .35f : .5f, k == AGAIN ? 1.25f : 1);
            feel(false);
            announce(k == AGAIN ? word + " was there already" : word + " doesn't count");
            return false;
        }
        found.add(word);
        list = null;
        justFound = 0;
        int n = worth(word.length());
        points += n;
        Fly f = new Fly();
        f.text = "+" + number(n);
        f.points = n;
        RectF o = core();
        f.x = o.left + x * o.width() / side;
        f.y = o.top + y * o.height() / side;
        if (Look.moves()) flying.add(f);
        else shownPoints.set(points);
        sound(Tones.FOUND, .55f, (float) Math.pow(2, Math.min(7, word.length() - 3) * 2 / 12f));
        feel(true);
        announce(word + ", " + n + " points");
        out.accept("found|" + word);
        return true;
    }

    /** What is being made right now. */
    String making() { return ""; }

    private boolean reader() {
        AccessibilityManager m = on.getSystemService(AccessibilityManager.class);
        return m != null && m.isTouchExplorationEnabled();
    }

    private void announce(String s) { if (live && reader()) announceForAccessibility(s); }

    // -- the clock

    private int tolled = 99;

    /** Seconds that are left. */
    private float rest_() { return clamp((began + time - System.currentTimeMillis()) / 1000f, 0, time / 1000f); }

    /** How far a tile has turned over, from 0 to 1. `i` says which one it is. */
    float turned(int i) {
        if (letters.isEmpty()) return 0;
        if (!phase.equals("play") || !live) return 1;
        float s = (System.currentTimeMillis() - (began - LEAD)) / 1000f;
        if (!Look.moves()) return s < .3f ? 0 : 1;
        return smooth((s - .12f - i * .035f) / .34f);
    }

    /** Seconds since the last picture, also when nothing moves. What is to be read has to stay for a while in any case. */
    float real;
    private long before;

    @Override final boolean tick(float dt) {
        long t0 = System.nanoTime();
        real = Math.min(.05f, (t0 - before) / 1e9f);
        before = t0;
        boolean more = small.tick(dt) | shownPoints.tick(dt) | moves(dt);
        ago += real;
        justFound += real;
        for (int i = flying.size() - 1; i >= 0; i--) {
            Fly f = flying.get(i);
            f.at += dt / .62f;
            if (f.at < 1) continue;
            flying.remove(i);
            shownPoints.to += f.points;
            bump = 0;
        }
        bump = Math.min(1, bump + dt / .3f);
        more |= !flying.isEmpty() || bump < 1 || ago < 1.4f && !said.isEmpty() || justFound < 1;
        if (count < 1) {
            count = Math.min(1, count + dt / 1.1f);
            more = true;
        }
        if (fling.computeScrollOffset()) {
            scroll = fling.getCurrY();
            more = true;
        }
        if (traced != null) {
            tracing += real;
            if (!trace(traced, tracing) && tracing > 2.2f) {
                traced = null;
                clear();
            }
            more = true;
        }
        if (demo != null) {
            demoTime += real;
            if (demoAt >= demo.length) {
                demo = null;
                clear();
                ended();
            } else if (!trace(demo[demoAt], demoTime)) {
                demoAt++;
                demoTime = 0;
                clear();
            }
            return true;
        }
        if (!live || !alone()) return more;
        float left = rest_();
        int s = (int) Math.ceil(left);
        if (s < tolled && !closed) {
            if (s == 10) {
                sound(Tones.TICK, .5f, 1);
                feel(true);
            } else if (s < 6 && s > 0) sound(Tones.TICK, .32f, s == 1 ? 1.12f : 1);
            if (s == 30 || s == 10) announce(s + " seconds");
        }
        tolled = s;
        if (left <= 0 && !closed) {
            closed = true;
            close();
            asked = 0;
            sound(Tones.TIME, .6f, 1);
            feel(true);
            announce("The time is over");
            out.accept("over");
            changed.run();
        } else if (closed) {
            // If something went wrong, it is asked for again.
            asked += real;
            if (asked > 1.5f) {
                asked = 0;
                out.accept("over");
            }
        }
        return true;
    }

    // -- drawing

    private void font(float size, int weight, int color, Paint.Align align) {
        if (wght != weight) t.setFontVariationSettings("'wght' " + weight);
        wght = weight;
        t.setTextSize(size);
        t.setColor(color);
        t.setTextAlign(align);
    }

    private float bump = 1, count = 1;

    @Override final void paint(Canvas c) {
        if (tiles == null || felt == null) return;
        RectF o = core();
        if (live) {
            if (alone()) {
                head(c, rest_());
                found(c);
            } else if (phase.equals("ready") && !over()) head(c, time / 1000f);
            else if (small.at > .5f) end(c, smooth(small.at * 2 - 1));
        }
        c.save();
        c.translate(o.left, o.top);
        c.scale(o.width() / side, o.height() / side);
        p.setColor(-1);
        c.drawBitmap(felt, null, new RectF(0, 0, side, side), p);
        letters(c);
        c.restore();
        if (!live || !alone()) return;
        if (closed) done(c, o);
        for (Fly f : flying) {
            float s = smooth(f.at), a = Math.min(1, f.at * 8) * (f.at > .6f ? (1 - f.at) / .4f : 1);
            float x1 = left() + wide() - sp(34), y1 = sp(26), x = mix(f.x, x1, s), y = mix(f.y, y1, s) - (float) Math.sin(Math.PI * s) * sp(30);
            // White over the felt, and green over the page.
            boolean on = o.contains(x, y - sp(8));
            font(sp(24 - 5 * s), 650, Stuff.clear(0, on ? .28f * a : 0), Paint.Align.CENTER);
            c.drawText(f.text, x, y + 1.5f * d, t);
            font(sp(24 - 5 * s), 650, Stuff.clear(on ? 0xffffffff : color(R.color.accent), a), Paint.Align.CENTER);
            c.drawText(f.text, x, y, t);
        }
    }

    /** Words in the middle of a place on the felt. */
    void label(Canvas c, String s, float x, float y, float size, int ink) {
        font(size, 600, ink, Paint.Align.CENTER);
        c.drawText(s, x, y + size * .364f, t);
    }

    private static String many(int words) { return number(words) + (words == 1 ? " word" : " words"); }

    static String number(int n) { return String.format(Locale.US, "%,d", n); }

    /** The clock on the left, the points on the right, and between them what is being made. */
    private void head(Canvas c, float left) {
        float x = left(), w = wide(), base = sp(36);
        int s = (int) Math.ceil(left);
        boolean last = s <= 10;
        float beat = last && !closed && Look.moves() ? 1 - (s - left) : 1, big = last ? 1 + .10f * (1 - out(1 - beat)) * (s > 0 ? 1 : 0) : 1;
        int calm = color(R.color.ink), warm = color(R.color.red);
        c.save();
        c.scale(big, big, x, base);
        font(sp(34), last ? 480 : 330, last ? warm : calm, Paint.Align.LEFT);
        t.setFontFeatureSettings("tnum");
        c.drawText(s / 60 + ":" + (s % 60 < 10 ? "0" : "") + s % 60, x, base, t);
        c.restore();
        float up = 1 + .12f * (float) Math.sin(Math.PI * bump) * (Look.moves() ? 1 : 0);
        c.save();
        c.scale(up, up, x + w, base);
        font(sp(34), 330, color(R.color.accent), Paint.Align.RIGHT);
        c.drawText(number(Math.round(shownPoints.at)), x + w, base, t);
        t.setFontFeatureSettings(null);
        c.restore();
        // The clock again, as a line that gets shorter.
        float y = sp(50), t = 2 * d;
        p.setColor(color(R.color.on));
        c.drawRoundRect(x, y - t, x + w, y + t, t, t, p);
        p.setColor(last ? warm : color(R.color.accent));
        float to = x + w * left * 1000 / time;
        if (to - x > 2 * t) c.drawRoundRect(x, y - t, to, y + t, t, t, p);
        if (alone()) pill(c, x + w / 2, sp(lying() ? 74 : 86));
    }

    /** The letters that were touched so far, or what came of the last ones. */
    private void pill(Canvas c, float x, float y) {
        String word = making();
        boolean fresh = !word.isEmpty();
        if (!fresh && (said.isEmpty() || ago > .9f)) return;
        int k = fresh ? judge(word) : what;
        float seen = fresh ? 1 : clamp((.9f - ago) / .22f, 0, 1);
        float shake = !fresh && k == NOTHING && Look.moves() ? (float) Math.sin(ago * 46) * 7 * d * clamp(1 - ago / .36f, 0, 1) : 0;
        if (!fresh) word = said;
        String more = k == NEW ? "  +" + number(worth(word.length())) : k == AGAIN ? "  again" : "";
        font(sp(18), 600, 0, Paint.Align.LEFT);
        word = word.toUpperCase(Locale.US);
        t.setLetterSpacing(.04f);
        float a = t.measureText(word), high = sp(17);
        t.setLetterSpacing(0);
        font(sp(14), 600, 0, Paint.Align.LEFT);
        float b = more.isEmpty() ? 0 : t.measureText(more), half = (a + b) / 2 + sp(15);
        int back = k == NEW ? color(R.color.accent) : k == AGAIN ? Letters.color(Letters.OLD, dark) : color(R.color.on);
        int ink = k == NEW ? color(R.color.on_accent) : k == AGAIN ? 0xff2a2410 : color(R.color.ink);
        x += shake;
        p.setColor(Stuff.clear(back, seen));
        c.drawRoundRect(x - half, y - high, x + half, y + high, high, high, p);
        font(sp(18), 600, Stuff.clear(ink, seen), Paint.Align.LEFT);
        t.setLetterSpacing(.04f);
        c.drawText(word, x - half + sp(15), y + sp(6.5f), t);
        t.setLetterSpacing(0);
        font(sp(14), 600, Stuff.clear(ink, seen * .85f), Paint.Align.LEFT);
        c.drawText(more, x - half + sp(15) + a, y + sp(6), t);
    }

    /** What was found so far, in the order it was found. If there is no more room, the first ones go. */
    private void found(Canvas c) {
        float x0 = left(), w = wide(), line = sp(25), y0, y1 = h() - (hasTools() ? foot : 8 * d);
        y0 = lying() ? sp(104) : felt(0).bottom + sp(14);
        int rows = (int) ((y1 - y0) / line);
        if (rows < 1) return;
        ArrayList<ArrayList<String>> all = new ArrayList<>();
        font(sp(16), 450, 0, Paint.Align.LEFT);
        float x = 0;
        for (String s : found) {
            float a = t.measureText(s) + sp(14);
            if (all.isEmpty() || x + a - sp(14) > w) {
                all.add(new ArrayList<>());
                x = 0;
            }
            all.get(all.size() - 1).add(s);
            x += a;
        }
        String newest = null;
        for (String s : found) newest = s;
        int first = Math.max(0, all.size() - rows);
        for (int i = first; i < all.size(); i++) {
            x = x0;
            for (String s : all.get(i)) {
                boolean fresh = s.equals(newest) && justFound < 1;
                int ink = color(R.color.mid);
                float in = fresh && Look.moves() ? out(justFound / .3f) : 1;
                font(sp(16), 450, fresh ? Stuff.clear(Stuff.blend(color(R.color.accent), ink, smooth(justFound)), in) : ink, Paint.Align.LEFT);
                c.drawText(s, x, y0 + line * (i - first) + sp(17) + (1 - in) * 8 * d, t);
                x += t.measureText(s) + sp(14);
            }
        }
        if (found.isEmpty()) {
            font(sp(15), 400, color(R.color.dim), Paint.Align.LEFT);
            float fits = t.measureText(hint()) / w;
            if (fits > 1) t.setTextSize(sp(15) / fits);
            c.drawText(hint(), x0, y0 + sp(17), t);
        }
    }

    abstract String hint();

    boolean hasTools() { return false; }

    private void done(Canvas c, RectF o) {
        p.setColor(Stuff.clear(dark ? 0xff0d1a16 : 0xff0b3a2f, .45f));
        c.drawRoundRect(o, 24 * d, 24 * d, p);
        font(sp(26), 480, -1, Paint.Align.CENTER);
        c.drawText("Time is up", o.centerX(), o.centerY() + sp(9), t);
    }

    // -- the end

    /** One line of the lists: a word at a place, with what it is worth. */
    private record Line(String word, float x, float y, float to, int color, int points) { }

    private ArrayList<Line> list;
    private final RectF listed = new RectF();
    private float listHigh, scroll;
    private final OverScroller fling = new OverScroller(getContext());
    private VelocityTracker speed;
    private String traced;
    private float tracing;

    private RectF listBox() {
        if (lying()) return new RectF(18 * d + columnWide() + 26 * d, 6 * d, w() - 330 * d, h() - 6 * d);
        return new RectF(left(), Math.max(felt(1).bottom, 4 * d + sp(84)) + 14 * d, left() + wide(), h() - foot - 6 * d);
    }

    private void end(Canvas c, float seen) {
        String name = who;
        int mine = now.optInt("points"), theirs = now.optInt("their_points");
        boolean both = now.has("their_points");
        String[] a = split(now.optString("mine")), b = split(now.optString("theirs"));
        float n = Look.moves() ? out(count) : 1;
        RectF o = felt(1);
        String other = both ? many(b.length) : switch (over() ? "" : now.optString("other")) {
            case "play" -> "is playing";
            case "done" -> "has played";
            case "ready" -> "still to play";
            default -> "";
        };
        String us = many(a.length);
        if (lying()) {
            float x = 18 * d, w = columnWide(), y = o.bottom + sp(30);
            person(c, x + w * .25f, y, w / 2, me == null ? "You" : me, number(both ? Math.round(mine * n) : mine), us, both && mine >= theirs, seen);
            person(c, x + w * .75f, y, w / 2, name, both ? number(Math.round(theirs * n)) : "", other, both && theirs >= mine, seen);
        } else {
            float w = (wide() - o.width()) / 2 - 6 * d, y = 4 * d + sp(26);
            person(c, left() + w / 2, y, w, me == null ? "You" : me, number(both ? Math.round(mine * n) : mine), us, both && mine >= theirs, seen);
            person(c, left() + wide() - w / 2, y, w, name, both ? number(Math.round(theirs * n)) : "", other, both && theirs >= mine, seen);
        }
        RectF box = listBox();
        if (box.height() < sp(30) || box.width() < sp(60)) return;
        if (list == null || !box.equals(listed)) lines(box, a, b, both);
        float most = Math.max(0, listHigh - box.height());
        scroll = clamp(scroll, 0, most);
        c.save();
        c.clipRect(box.left - 8 * d, box.top, box.right + 8 * d, box.bottom);
        for (Line l : list) {
            float y = box.top + l.y - scroll;
            if (y < box.top - sp(8) || y > box.bottom + sp(28)) continue;
            boolean head = l.points < 0, here = l.word.equals(traced);
            font(sp(head ? 14 : 16), here ? 650 : head ? 550 : 450, Stuff.clear(here ? color(R.color.accent) : l.color, seen), Paint.Align.LEFT);
            c.drawText(l.word, l.x, y, t);
            if (l.points <= 0 || l.to == 0) continue;
            font(sp(13), 400, Stuff.clear(color(R.color.dim), seen), Paint.Align.RIGHT);
            c.drawText(number(l.points), l.to, y, t);
        }
        if (both && split > 0) {
            p.setColor(Stuff.clear(color(R.color.line), seen));
            float x = box.centerX(), y = box.top - scroll;
            c.drawRect(x - d * .5f, Math.max(box.top, y), x + d * .5f, y + split, p);
        }
        fade(c, box, scroll > 0, scroll < most);
        c.restore();
    }

    private void fade(Canvas c, RectF b, boolean above, boolean below) {
        int m = color(R.color.main), n = m & 0xffffff;
        float s = 26 * d;
        if (above) {
            p.setShader(new LinearGradient(0, b.top, 0, b.top + s, m, n, Shader.TileMode.CLAMP));
            c.drawRect(b.left - 8 * d, b.top, b.right + 8 * d, b.top + s, p);
        }
        if (below) {
            p.setShader(new LinearGradient(0, b.bottom - s, 0, b.bottom, n, m, Shader.TileMode.CLAMP));
            c.drawRect(b.left - 8 * d, b.bottom - s, b.right + 8 * d, b.bottom, p);
        }
        p.setShader(null);
    }

    private void person(Canvas c, float x, float y, float w, String name, String points, String more, boolean ahead, float seen) {
        font(sp(14), 550, Stuff.clear(color(R.color.mid), seen), Paint.Align.CENTER);
        c.drawText(short_(name, w), x, y, t);
        font(sp(29), ahead ? 450 : 330, Stuff.clear(color(ahead ? R.color.accent : R.color.ink), seen), Paint.Align.CENTER);
        float fits = t.measureText(points) / Math.max(1, w - 4 * d);
        if (fits > 1) t.setTextSize(sp(29) / fits);
        t.setFontFeatureSettings("tnum");
        c.drawText(points, x, y + sp(34), t);
        t.setFontFeatureSettings(null);
        font(sp(13), 400, Stuff.clear(color(R.color.dim), seen), Paint.Align.CENTER);
        c.drawText(short_(more, w), x, y + sp(points.isEmpty() ? 26 : 55), t);
    }

    private String short_(String s, float w) {
        if (t.measureText(s) <= w) return s;
        while (s.length() > 1 && t.measureText(s + "…") > w) s = s.substring(0, s.length() - 1);
        return s + "…";
    }

    /** How far down the two columns go. */
    private float split;

    private void lines(RectF b, String[] mine, String[] theirs, boolean both) {
        list = new ArrayList<>();
        listed.set(b);
        float line = sp(27), y = sp(18);
        int ink = color(R.color.ink), dim = color(R.color.dim);
        Comparator<String> best = Comparator.comparingInt((String s) -> -s.length()).thenComparing(s -> s);
        Arrays.sort(mine, best);
        Arrays.sort(theirs, best);
        split = 0;
        if (both) {
            HashSet<String> a = new HashSet<>(List.of(mine)), o = new HashSet<>(List.of(theirs));
            float mid = b.centerX(), gap = 14 * d;
            for (int i = 0; i < Math.max(mine.length, theirs.length); i++) {
                // What both have found doesn't make a difference, so it stands back.
                if (i < mine.length) list.add(new Line(mine[i], b.left, y, mid - gap, o.contains(mine[i]) ? dim : ink, worth(mine[i].length())));
                if (i < theirs.length) list.add(new Line(theirs[i], mid + gap, y, b.right, a.contains(theirs[i]) ? dim : ink, worth(theirs[i].length())));
                y += line;
            }
            split = Math.max(0, y - line + sp(6));
            String[] left = split(now.optString("left"));
            if (left.length > 0) {
                y += sp(split > 0 ? 14 : 0);
                list.add(new Line("Nobody found", b.left, y, 0, dim, -1));
                y = flow(left, b, y + line, line, color(R.color.accent));
            }
            y += sp(8);
            list.add(new Line(now.optString("count") + " words are in these letters.", b.left, y, 0, dim, -1));
        } else {
            y = flow(mine, b, y, line, ink) - line;
        }
        listHigh = y + sp(14);
    }

    private float flow(String[] all, RectF b, float y, float line, int color) {
        font(sp(16), 450, 0, Paint.Align.LEFT);
        float x = b.left;
        for (String s : all) {
            float w = t.measureText(s);
            if (x + w > b.right && x > b.left) {
                x = b.left;
                y += line;
            }
            list.add(new Line(s, x, y, 0, color, 0));
            x += w + sp(16);
        }
        return y + line;
    }

    // -- the finger

    private float downY, lastY, downX;
    private boolean scrolls;

    @Override public final boolean onTouchEvent(MotionEvent m) {
        if (!live) return super.onTouchEvent(m);
        int act = m.getActionMasked();
        if (alone()) {
            if (!playing()) return true;
            RectF o = core();
            float k = side / o.width();
            if (act == MotionEvent.ACTION_DOWN) getParent().requestDisallowInterceptTouchEvent(true);
            // Everything the finger went over counts, also between two frames.
            if (act == MotionEvent.ACTION_MOVE) for (int i = 0; i < m.getHistorySize(); i++)
                touch(act, (m.getHistoricalX(i) - o.left) * k, (m.getHistoricalY(i) - o.top) * k);
            int i = m.getActionIndex();
            // A second finger is as good as the first where letters are only tapped.
            touch(act, (m.getX(i) - o.left) * k, (m.getY(i) - o.top) * k);
            if (act == MotionEvent.ACTION_UP) performClick();
            wake();
            return true;
        }
        if (list == null || small.to == 0) return super.onTouchEvent(m);
        RectF b = listBox();
        switch (act) {
            case MotionEvent.ACTION_DOWN -> {
                if (!b.contains(m.getX(), m.getY())) return false;
                fling.forceFinished(true);
                downX = m.getX();
                downY = lastY = m.getY();
                scrolls = false;
                speed = VelocityTracker.obtain();
                speed.addMovement(m);
            }
            case MotionEvent.ACTION_MOVE -> {
                if (speed != null) speed.addMovement(m);
                if (Math.abs(m.getY() - downY) > 8 * d) scrolls = true;
                if (scrolls) scroll -= m.getY() - lastY;
                lastY = m.getY();
            }
            case MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (speed == null) break;
                speed.computeCurrentVelocity(1000);
                int most = Math.round(Math.max(0, listHigh - b.height()));
                if (scrolls) fling.fling(0, Math.round(scroll), 0, Math.round(-speed.getYVelocity()), 0, 0, 0, most);
                else if (act == MotionEvent.ACTION_UP) pick(downX, downY - b.top + scroll);
                speed.recycle();
                speed = null;
            }
            default -> { }
        }
        wake();
        return true;
    }

    /** A word that is touched is shown on the felt. */
    private void pick(float x, float y) {
        performClick();
        for (Line l : list) {
            font(sp(16), 450, 0, Paint.Align.LEFT);
            float to = Math.max(l.to, l.x + t.measureText(l.word) + sp(6));
            if (l.points < 0 || y > l.y + sp(9) || y < l.y - sp(18) || x < l.x - sp(6) || x > to) continue;
            clear();
            traced = l.word;
            tracing = 0;
            sound(Tones.TABLE, .35f, 1);
            feel(false);
        }
    }

    @Override public boolean performClick() {
        super.performClick();
        return true;
    }

    @Override void tools(Consumer<View> row) {
        if (!live) return;
        if (phase.equals("ready") && !over()) row.accept(Look.pill(on, Look.FULL, "Start", () -> {
            if (!phase.equals("ready") || starting) return;
            starting = true;
            postDelayed(() -> starting = false, 1500);
            sound(Tones.WHOOSH, .4f, 1);
            out.accept("round");
        }));
    }

    private boolean starting;

    // -- for somebody who can't see it

    @Override String say() {
        String name = who;
        String[] a = split(now.optString("mine")), b = split(now.optString("theirs")), left = split(now.optString("left"));
        return switch (phase) {
            case "mix" -> "The letters are being mixed.";
            case "ready" -> "The letters lie face down until you start.";
            case "play" -> "Your round is on. " + many(found.size()) + " so far.";
            default -> "You found " + many(a.length) + " for " + now.optString("points", "0") + " points. " + String.join(", ", a) + ". "
                + (now.has("theirs") ? name + " found " + many(b.length) + " for " + now.optString("their_points") + " points. " + String.join(", ", b)
                + ". " + (left.length == 0 ? "" : "Nobody found " + String.join(", ", left) + ".") : "");
        };
    }

    private final ArrayList<Node> nodes = new ArrayList<>();
    private int focus = -1, hovered = -1;

    private boolean told() {
        nodes.clear();
        if (live && alone() && !closed && tiles != null) nodes(nodes);
        return !nodes.isEmpty();
    }

    /** From the felt to the view. */
    RectF at(float x, float y, float s) {
        RectF o = core();
        float k = o.width() / side;
        return new RectF(o.left + (x - s / 2) * k, o.top + (y - s / 2) * k, o.left + (x + s / 2) * k, o.top + (y + s / 2) * k);
    }

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return live && alone() ? provider : null; }

    @Override protected boolean dispatchHoverEvent(MotionEvent m) {
        if (!live || !alone() || !reader() || !told()) return super.dispatchHoverEvent(m);
        int to = -1;
        if (m.getActionMasked() != MotionEvent.ACTION_HOVER_EXIT)
            for (int i = 0; i < nodes.size(); i++) if (nodes.get(i).at.contains(m.getX(), m.getY())) to = i;
        if (to != hovered) {
            if (to >= 0) event(to, AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
            if (hovered >= 0) event(hovered, AccessibilityEvent.TYPE_VIEW_HOVER_EXIT);
            hovered = to;
        }
        return true;
    }

    private void event(int i, int type) {
        AccessibilityEvent v = new AccessibilityEvent(type);
        v.setPackageName(on.getPackageName());
        v.setClassName("android.widget.Button");
        v.setSource(this, i);
        if (i < nodes.size()) v.setContentDescription(nodes.get(i).says);
        if (getParent() != null) getParent().requestSendAccessibilityEvent(this, v);
    }

    private final AccessibilityNodeProvider provider = new AccessibilityNodeProvider() {
        @Override public AccessibilityNodeInfo createAccessibilityNodeInfo(int id) {
            told();
            if (id == HOST_VIEW_ID) {
                AccessibilityNodeInfo n = new AccessibilityNodeInfo(WordView.this);
                onInitializeAccessibilityNodeInfo(n);
                for (int i = 0; i < nodes.size(); i++) n.addChild(WordView.this, i);
                return n;
            }
            if (id < 0 || id >= nodes.size()) return null;
            Node x = nodes.get(id);
            AccessibilityNodeInfo n = new AccessibilityNodeInfo(WordView.this, id);
            n.setPackageName(on.getPackageName());
            n.setClassName("android.widget.Button");
            n.setParent(WordView.this);
            n.setContentDescription(x.says);
            int[] o = new int[2];
            getLocationOnScreen(o);
            Rect r = new Rect();
            x.at.round(r);
            r.offset(o[0], o[1]);
            n.setBoundsInScreen(r);
            n.setEnabled(true);
            n.setClickable(true);
            n.setVisibleToUser(true);
            n.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK);
            n.setAccessibilityFocused(focus == id);
            n.addAction(focus == id ? AccessibilityNodeInfo.AccessibilityAction.ACTION_CLEAR_ACCESSIBILITY_FOCUS
                : AccessibilityNodeInfo.AccessibilityAction.ACTION_ACCESSIBILITY_FOCUS);
            return n;
        }

        @Override public boolean performAction(int id, int action, Bundle args) {
            if (id == HOST_VIEW_ID) return performAccessibilityAction(action, args);
            told();
            if (id < 0 || id >= nodes.size()) return false;
            switch (action) {
                case AccessibilityNodeInfo.ACTION_ACCESSIBILITY_FOCUS -> {
                    focus = id;
                    event(id, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUSED);
                }
                case AccessibilityNodeInfo.ACTION_CLEAR_ACCESSIBILITY_FOCUS -> {
                    focus = -1;
                    event(id, AccessibilityEvent.TYPE_VIEW_ACCESSIBILITY_FOCUS_CLEARED);
                }
                case AccessibilityNodeInfo.ACTION_CLICK -> {
                    if (playing()) nodes.get(id).tap.run();
                    event(id, AccessibilityEvent.TYPE_VIEW_CLICKED);
                }
                default -> { return false; }
            }
            wake();
            return true;
        }
    };
}
