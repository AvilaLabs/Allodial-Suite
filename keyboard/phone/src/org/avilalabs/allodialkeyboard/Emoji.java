package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextPaint;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityNodeProvider;
import android.widget.OverScroller;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** All emoji in rows that scroll, with their groups below. Or one row that goes sideways, with those that somebody looks for. */
final class Emoji extends View {
    interface Then {
        void take(String s);

        boolean back(int many);

        void letters();

        void search();
    }

    private static final class One {
        final String sign, name, words;
        final boolean tones;

        One(String sign, String name, String words, boolean tones) {
            this.sign = sign;
            this.name = name;
            this.words = words;
            this.tones = tones;
        }
    }

    private static final String[] GROUPS = {"Used lately", "Smileys & Emotion", "People & Body", "Animals & Nature", "Food & Drink", "Travel & Places",
        "Activities", "Objects", "Symbols", "Flags"};
    private static final String[] SIGNS = {"", "🙂", "👋", "🐻", "🍎", "🚗", "⚽", "💡", "🔣", "🏁"};
    private static List<List<One>> all;

    /** It is on its way out, and a touch is for the keys under it. */
    boolean leaving;
    private final boolean one;
    private final Then then;
    private final boolean keep;
    private final TextPaint signs = new TextPaint(Paint.ANTI_ALIAS_FLAG), words = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final OverScroller scroll;
    private final Handler later = new Handler(Looper.getMainLooper());
    private final float dp;
    private final int slop;
    private final Drawable find, recent, delete;
    /** A row has a heading or some emoji. */
    private final List<Object> rows = new ArrayList<>();
    private final int[] begins = new int[GROUPS.length];
    private List<One> found = new ArrayList<>();
    private int across = 8, bottom, at, most, many, pressed = -1;
    private float cell, bar, head, lastX, lastY, downX, downY;
    private boolean moves, deletes;
    private VelocityTracker speed;
    private One toned;
    private int tone;
    private float tonedX, tonedY;

    Emoji(Context c, boolean one, Then then, boolean keep) {
        super(c);
        this.one = one;
        this.then = then;
        this.keep = keep;
        dp = getResources().getDisplayMetrics().density;
        slop = ViewConfiguration.get(c).getScaledTouchSlop();
        scroll = new OverScroller(c);
        signs.setTextAlign(Paint.Align.CENTER);
        signs.setColor(-1 & c.getColor(R.color.ink));
        words.setTypeface(getResources().getFont(R.font.inter));
        words.setColor(c.getColor(R.color.dim));
        words.setTextSize(13 * dp);
        find = Look.icon(c, R.drawable.i_search, c.getColor(R.color.mid));
        recent = Look.icon(c, R.drawable.k_recent, c.getColor(R.color.mid));
        delete = Look.icon(c, R.drawable.k_delete, c.getColor(R.color.ink));
        setBackgroundColor(Set.ground(c));
        read(c);
    }

    void bottom(int px) {
        bottom = px;
        invalidate();
    }

    private static void read(Context c) {
        if (all != null) return;
        List<List<One>> l = new ArrayList<>();
        Paint p = new Paint();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getAssets().open("emoji.txt"), StandardCharsets.UTF_8))) {
            for (String s; (s = r.readLine()) != null;) {
                String[] t = s.split("\t", -1);
                if (t.length < 3) {
                    l.add(new ArrayList<>());
                    continue;
                }
                // Only those that this phone can draw
                if (!p.hasGlyph(t[0])) continue;
                boolean tones = t[1].startsWith("*");
                l.get(l.size() - 1).add(new One(t[0], tones ? t[1].substring(1) : t[1], t[2], tones));
            }
        } catch (IOException e) {
            // Then there are none, and the letters are still there.
        }
        all = l;
    }

    // -- where everything is

    private void lay() {
        float w = getWidth();
        if (w == 0) return;
        bar = one ? 0 : 46 * dp;
        head = 30 * dp;
        across = Math.max(7, (int) (w / (46 * dp)));
        cell = one ? getHeight() : w / across;
        signs.setTextSize(Math.min(cell * .62f, 28 * dp));
        rows.clear();
        if (one) {
            most = Math.max(0, (int) (found.size() * cell - w));
            return;
        }
        for (int g = 0; g < GROUPS.length; g++) {
            begins[g] = rows.size();
            List<One> in = g == 0 ? lately() : g <= all.size() ? all.get(g - 1) : List.of();
            if (in.isEmpty()) continue;
            rows.add(GROUPS[g]);
            for (int i = 0; i < in.size(); i += across) rows.add(in.subList(i, Math.min(in.size(), i + across)));
        }
        float high = 0;
        for (Object r : rows) high += high(r);
        most = Math.max(0, (int) (high - (getHeight() - bar - bottom)));
        at = Math.min(at, most);
    }

    private static List<One> lately() {
        List<One> l = new ArrayList<>();
        for (String s : Store.recent) l.add(new One(s, s, "", false));
        return l;
    }

    private float high(Object row) { return row instanceof String ? head : cell; }

    @Override protected void onSizeChanged(int w, int h, int ow, int oh) { lay(); }

    /** Shows those that have all of these words in their name. */
    void find(String s) {
        found = new ArrayList<>();
        String[] ask = s.toLowerCase(Locale.ROOT).trim().split("\\s+");
        if (ask[0].isEmpty()) {
            found = lately();
        } else {
            // First those that are called so, then those that have to do with it.
            List<One> more = new ArrayList<>();
            for (List<One> g : all) for (One o : g) {
                int is = fits(o, ask);
                if (is == 2) found.add(o);
                else if (is == 1) more.add(o);
            }
            found.addAll(more);
        }
        at = 0;
        scroll.abortAnimation();
        lay();
        invalidate();
    }

    private static int fits(One o, String[] ask) {
        int least = 2;
        for (String a : ask) {
            int is = begins(o.name, a) ? 2 : begins(o.words, a) ? 1 : 0;
            least = Math.min(least, is);
        }
        return least;
    }

    private static boolean begins(String in, String a) {
        for (int i = in.indexOf(a); i >= 0; i = in.indexOf(a, i + 1)) if (i == 0 || !Character.isLetter(in.charAt(i - 1))) return true;
        return false;
    }

    /** The number of the one at this place: its row times 100 and its column. -1 if there is none. */
    private int hit(float x, float y) {
        if (one) {
            int i = (int) ((x + at) / cell);
            return i >= 0 && i < found.size() ? i : -1;
        }
        if (y > getHeight() - bar - bottom) return -1;
        float top = -at;
        for (int r = 0; r < rows.size(); r++) {
            float h = high(rows.get(r));
            if (y >= top && y < top + h) {
                int i = (int) (x / cell);
                return rows.get(r) instanceof List<?> l && i < l.size() ? r * 100 + i : -1;
            }
            top += h;
        }
        return -1;
    }

    private One one(int n) {
        if (n < 0) return null;
        if (one) return n < found.size() ? found.get(n) : null;
        if (n / 100 < rows.size() && rows.get(n / 100) instanceof List<?> l && n % 100 < l.size() && l.get(n % 100) instanceof One o) return o;
        return null;
    }

    // -- fingers

    @Override public boolean onTouchEvent(MotionEvent e) {
        if (leaving) return false;
        float x = e.getX(), y = e.getY();
        if (speed == null) speed = VelocityTracker.obtain();
        speed.addMovement(e);
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN -> {
                downX = lastX = x;
                downY = lastY = y;
                moves = !scroll.isFinished();
                scroll.abortAnimation();
                deletes = false;
                if (!one && y > getHeight() - bar - bottom) {
                    if (x > getWidth() - 52 * dp) {
                        deletes = true;
                        many = 0;
                        Buzz.press(this);
                        then.back(0);
                        later.postDelayed(this::again, 380);
                    }
                } else if (!moves) {
                    pressed = hit(x, y);
                    One o = one(pressed);
                    if (o != null && o.tones && !one) later.postDelayed(() -> tones(o), 320);
                }
                invalidate();
            }
            case MotionEvent.ACTION_MOVE -> {
                if (toned != null) {
                    tone = Math.max(0, Math.min(5, (int) ((x - tonedX) / cell)));
                    invalidate();
                    return true;
                }
                if (deletes) return true;
                if (!moves && Math.hypot(x - downX, y - downY) > slop) {
                    moves = true;
                    pressed = -1;
                    later.removeCallbacksAndMessages(null);
                }
                if (moves) {
                    at = Math.max(0, Math.min(most, Math.round(at + (one ? lastX - x : lastY - y))));
                    invalidate();
                }
                lastX = x;
                lastY = y;
            }
            case MotionEvent.ACTION_UP -> {
                later.removeCallbacksAndMessages(null);
                if (toned != null) {
                    take(new One(toned(toned.sign, tone), "", "", false));
                    toned = null;
                } else if (moves) {
                    speed.computeCurrentVelocity(1000);
                    if (one) scroll.fling(at, 0, (int) -speed.getXVelocity(), 0, 0, most, 0, 0);
                    else scroll.fling(0, at, 0, (int) -speed.getYVelocity(), 0, 0, 0, most);
                } else if (!deletes) {
                    if (!one && y > getHeight() - bar - bottom) bar(x);
                    else if (one(pressed) != null) take(one(pressed));
                }
                end();
            }
            case MotionEvent.ACTION_CANCEL -> {
                later.removeCallbacksAndMessages(null);
                toned = null;
                end();
            }
            default -> { }
        }
        return true;
    }

    private void end() {
        pressed = -1;
        deletes = false;
        if (speed != null) speed.recycle();
        speed = null;
        invalidate();
    }

    private void again() {
        many++;
        if (then.back(many)) later.postDelayed(this::again, many > 18 ? 170 : 60);
    }

    private void take(One o) {
        Buzz.press(this);
        if (keep) {
            Store.recent.remove(o.sign);
            Store.recent.add(0, o.sign);
            while (Store.recent.size() > 32) Store.recent.remove(Store.recent.size() - 1);
        }
        then.take(o.sign);
    }

    private void tones(One o) {
        toned = o;
        tone = 0;
        tonedX = Math.max(4 * dp, Math.min(downX - cell / 2, getWidth() - 4 * dp - cell * 6));
        tonedY = Math.max(2 * dp, downY - cell * 1.7f);
        Buzz.tick(this);
        invalidate();
    }

    /** With a tone right after the first sign, where Unicode wants it. */
    private static String toned(String s, int tone) {
        if (tone == 0) return s;
        int n = Character.charCount(s.codePointAt(0));
        String rest = s.substring(n);
        if (rest.startsWith("\ufe0f")) rest = rest.substring(1);
        return s.substring(0, n) + new String(Character.toChars(0x1f3fa + tone)) + rest;
    }

    private int places() { return GROUPS.length + 1; }

    private void bar(float x) {
        Buzz.press(this);
        float from = 58 * dp, each = (getWidth() - from - 52 * dp) / places();
        if (x < from) {
            then.letters();
            return;
        }
        int i = (int) ((x - from) / each);
        if (i == 0) {
            then.search();
            return;
        }
        float top = 0;
        for (int r = 0; r < rows.size() && r < begins[Math.min(i, GROUPS.length) - 1]; r++) top += high(rows.get(r));
        int to = Math.min(most, (int) top);
        if (Look.moves()) scroll.startScroll(0, at, 0, to - at, 260);
        else at = to;
        invalidate();
    }

    @Override public void computeScroll() {
        if (!scroll.computeScrollOffset()) return;
        at = one ? scroll.getCurrX() : scroll.getCurrY();
        postInvalidateOnAnimation();
    }

    // -- drawing

    @Override protected void onDraw(Canvas c) {
        float base = signs.getTextSize() * .36f;
        if (one) {
            for (int i = (int) (at / cell); i < found.size() && i * cell - at < getWidth(); i++) sign(c, found.get(i), i * cell - at, 0, i == pressed, base);
            if (found.isEmpty()) c.drawText("There is none with this name.", 18 * dp, getHeight() * .6f, words);
            return;
        }
        float top = -at, end = getHeight() - bar - bottom;
        int now = 0;
        c.save();
        c.clipRect(0, 0, getWidth(), end);
        for (int r = 0; r < rows.size() && top < end; r++) {
            Object row = rows.get(r);
            float h = high(row);
            if (top + h > 0) {
                if (row instanceof String s) {
                    c.drawText(s, 12 * dp, top + h * .68f, words);
                } else if (row instanceof List<?> l) {
                    for (int i = 0; i < l.size(); i++) if (l.get(i) instanceof One o) sign(c, o, i * cell, top, pressed == r * 100 + i, base);
                }
            }
            if (top <= head) for (int g = 0; g < GROUPS.length; g++) if (begins[g] <= r) now = g;
            top += h;
        }
        c.restore();
        // The bar with the way back, the search, the groups and delete
        float y = end + bar / 2, from = 58 * dp, each = (getWidth() - from - 52 * dp) / places();
        words.setTextSize(15 * dp);
        words.setColor(getContext().getColor(R.color.ink));
        c.drawText("ABC", 14 * dp, y + 5.5f * dp, words);
        words.setTextSize(13 * dp);
        words.setColor(getContext().getColor(R.color.dim));
        draw(c, find, from + each / 2, y);
        float size = signs.getTextSize();
        signs.setTextSize(17 * dp);
        for (int g = 0; g < GROUPS.length; g++) {
            float x = from + (g + 1.5f) * each;
            if (g == now) {
                fill.setColor(getContext().getColor(R.color.cap_press));
                c.drawRoundRect(x - each / 2, y - 16 * dp, x + each / 2, y + 16 * dp, 9 * dp, 9 * dp, fill);
            }
            if (g == 0) draw(c, recent, x, y);
            else c.drawText(SIGNS[g], x, y + 6 * dp, signs);
        }
        signs.setTextSize(size);
        draw(c, delete, getWidth() - 27 * dp, y);
        if (toned != null) {
            fill.setColor(getContext().getColor(R.color.cap));
            c.drawRoundRect(tonedX - 4 * dp, tonedY, tonedX + cell * 6 + 4 * dp, tonedY + cell, 12 * dp, 12 * dp, fill);
            for (int i = 0; i < 6; i++) {
                if (i == tone) {
                    fill.setColor(getContext().getColor(R.color.accent));
                    c.drawRoundRect(tonedX + i * cell, tonedY + 3 * dp, tonedX + (i + 1) * cell, tonedY + cell - 3 * dp, 9 * dp, 9 * dp, fill);
                }
                c.drawText(toned(toned.sign, i), tonedX + (i + .5f) * cell, tonedY + cell / 2 + base, signs);
            }
        }
    }

    private void sign(Canvas c, One o, float x, float y, boolean on, float base) {
        if (on) {
            fill.setColor(getContext().getColor(R.color.cap_press));
            c.drawRoundRect(x + 2 * dp, y + 2 * dp, x + cell - 2 * dp, y + cell - 2 * dp, 9 * dp, 9 * dp, fill);
        }
        c.drawText(o.sign, x + cell / 2, y + cell / 2 + base, signs);
    }

    private void draw(Canvas c, Drawable d, float x, float y) {
        int s = Math.round(11 * dp);
        d.setBounds(Math.round(x) - s, Math.round(y) - s, Math.round(x) + s, Math.round(y) + s);
        d.draw(c);
    }

    // -- for whoever can't see it: each emoji has its name, and lifting the finger takes it

    private int hovered = -1;

    @Override public boolean dispatchHoverEvent(MotionEvent e) {
        int n = !one && e.getY() > getHeight() - bar - bottom ? 100_000 + place(e.getX()) : hit(e.getX(), e.getY());
        if (e.getActionMasked() == MotionEvent.ACTION_HOVER_EXIT) {
            hovered = -1;
            use(n);
        } else if (n != hovered) {
            hovered = n;
            if (n >= 0) say(n);
        }
        return true;
    }

    /** Along the bar: 0 the letters, 1 the search, then the groups, and delete. */
    private int place(float x) {
        float from = 58 * dp, each = (getWidth() - from - 52 * dp) / places();
        return x < from ? 0 : x > getWidth() - 52 * dp ? places() + 1 : 1 + (int) ((x - from) / each);
    }

    private void use(int n) {
        if (n >= 100_000) {
            int p = n - 100_000;
            if (p == places() + 1) then.back(0);
            else bar(p == 0 ? 0 : 58 * dp + (p - .5f) * (getWidth() - 110 * dp) / places());
        } else if (one(n) != null) {
            take(one(n));
        }
    }

    private String name(int n) {
        if (n >= 100_000) {
            int p = n - 100_000;
            return p == 0 ? "Letters" : p == 1 ? "Search emoji" : p == places() + 1 ? "Delete" : GROUPS[Math.min(p - 2, GROUPS.length - 1)];
        }
        One o = one(n);
        return o == null ? "" : o.name;
    }

    private void say(int n) {
        AccessibilityEvent e = new AccessibilityEvent(AccessibilityEvent.TYPE_VIEW_HOVER_ENTER);
        e.setPackageName(getContext().getPackageName());
        e.setClassName("android.widget.Button");
        e.setSource(this, n);
        e.getText().add(name(n));
        getParent().requestSendAccessibilityEvent(this, e);
    }

    private final AccessibilityNodeProvider nodes = new AccessibilityNodeProvider() {
        @Override public AccessibilityNodeInfo createAccessibilityNodeInfo(int id) {
            if (id == HOST_VIEW_ID) {
                AccessibilityNodeInfo i = new AccessibilityNodeInfo(Emoji.this);
                onInitializeAccessibilityNodeInfo(i);
                i.setContentDescription("Emoji");
                return i;
            }
            AccessibilityNodeInfo i = new AccessibilityNodeInfo(Emoji.this, id);
            i.setPackageName(getContext().getPackageName());
            i.setClassName("android.widget.Button");
            i.setParent(Emoji.this);
            i.setContentDescription(name(id));
            i.setEnabled(true);
            i.setVisibleToUser(true);
            i.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK);
            int[] at = new int[2];
            getLocationOnScreen(at);
            i.setBoundsInScreen(new android.graphics.Rect(at[0], at[1], at[0] + getWidth(), at[1] + getHeight()));
            return i;
        }

        @Override public boolean performAction(int id, int action, Bundle more) {
            if (action != AccessibilityNodeInfo.ACTION_CLICK || id == HOST_VIEW_ID) return false;
            use(id);
            return true;
        }
    };

    @Override public AccessibilityNodeProvider getAccessibilityNodeProvider() { return nodes; }
}
