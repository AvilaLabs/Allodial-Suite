package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Rect;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Space;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Takes the words of a key with letters of its own, so the keyboard of the phone never gets to see them. Only what can still become one of the
 * 2048 words can be pressed. `asked` are the places of the words that it wants, or null for all of them.
 */
final class Typing extends LinearLayout {
    private static final String[] ROWS = {"qwertyuiop", "asdfghjkl", "zxcvbnm"};
    private static String[] list;

    /** What it looks like comes from here, as the pages of the key have colors of their own. */
    private final Context on;
    private final int[] asked;
    private final Runnable changed;
    private final List<String> words = new ArrayList<>();
    private final LinearLayout grid;
    private final TextView[] offers = new TextView[3], keys = new TextView[26];
    private String now = "";

    /** The list comes from the core once. */
    static void ready(MainActivity on, Runnable then) {
        if (list != null) then.run();
        else on.act(() -> new String(Core.run("word-list"), java.nio.charset.StandardCharsets.UTF_8).trim().split("\\s+"), l -> {
            list = l;
            then.run();
        });
    }

    Typing(Context on, int[] asked, Runnable changed) {
        super(on);
        this.on = on;
        this.asked = asked;
        this.changed = changed;
        setOrientation(VERTICAL);
        grid = Look.add(this, Look.column(on), 0);
        // The letters are where the thumbs are, and the words above. A bare view would take all the room here, before anybody knows how much there is.
        addView(new Space(on), new LayoutParams(1, 0, 1));
        LinearLayout r = Look.row(on);
        for (int i = 0; i < 3; i++) {
            TextView t = offers[i] = Look.pill(on, Look.SOFT, "", () -> { });
            t.setPadding(0, 0, 0, 0);
            t.setSingleLine();
            t.setOnClickListener(v -> take(((TextView) v).getText().toString()));
            Look.add(r, t, 0, 0, 1).getLayoutParams().height = LayoutParams.MATCH_PARENT; // as high as the others, also with smaller letters
            if (i > 0) ((LayoutParams) t.getLayoutParams()).leftMargin = Look.dp(on, 6);
        }
        Look.add(this, r, 16);
        for (int k = 0; k < 3; k++) {
            LinearLayout line = Look.row(on);
            line.setGravity(Gravity.CENTER);
            line.setMotionEventSplittingEnabled(true);
            line.setWeightSum(10);
            for (char ch : ROWS[k].toCharArray()) {
                TextView t = key(String.valueOf(ch), () -> press(ch));
                keys[ch - 'a'] = t;
                line.addView(t, cell(1));
            }
            if (k == 2) {
                View b = Look.button(on, R.drawable.i_erase, on.getColor(R.color.ink), "Delete", this::back);
                b.setOnLongClickListener(v -> {
                    now = "";
                    show();
                    return true;
                });
                line.addView(b, cell(1.5f));
            }
            Look.add(this, line, k == 0 ? 12 : 4);
        }
        // From left to right in every language, since the words are English.
        setLayoutDirection(LAYOUT_DIRECTION_LTR);
        show();
    }

    /** On a small phone everything here is lower, so that the words and the letters are on the screen together. */
    private static boolean low(Context on) { return on.getResources().getConfiguration().screenHeightDp <= 700; }

    private LayoutParams cell(float weight) {
        LayoutParams p = new LayoutParams(0, Look.dp(on, low(on) ? 44 : 50), weight);
        p.leftMargin = p.rightMargin = Look.dp(on, 2);
        return p;
    }

    private TextView key(String c, Runnable tap) {
        TextView t = Look.text(on, c, 20, R.color.ink);
        t.setGravity(Gravity.CENTER);
        Look.press(t, Look.round(on.getColor(R.color.on), Look.dp(on, 9)), Look.dp(on, 9), () -> {
            Look.tick(t);
            tap.run();
        });
        // It counts when the finger comes down. Whoever types fast has the next finger down before this one is up.
        t.setOnTouchListener((v, e) -> {
            int a = e.getActionMasked();
            if (a == MotionEvent.ACTION_DOWN) v.performClick();
            v.setPressed(a == MotionEvent.ACTION_DOWN || a == MotionEvent.ACTION_MOVE);
            return true;
        });
        t.setAccessibilityDelegate(Look.BUTTON);
        return t;
    }

    List<String> words() { return words; }

    /** Whether somebody goes on after 12 words. */
    boolean more() { return asked == null && (words.size() > 12 || words.size() == 12 && !now.isEmpty()); }

    private int most() { return asked == null ? 24 : asked.length; }

    boolean full() { return words.size() >= most(); }

    private void press(char c) {
        if (full() || from(now + c).isEmpty()) return;
        now += c;
        show();
        if (more() && words.size() == 12 && now.length() == 1) changed.run();
    }

    private void back() {
        if (!now.isEmpty()) now = now.substring(0, now.length() - 1);
        else if (!words.isEmpty()) {
            // The last word comes back to be changed.
            now = words.remove(words.size() - 1);
            now = now.substring(0, now.length() - 1);
        } else return;
        show();
        changed.run();
    }

    private void take(String w) {
        if (w.isEmpty() || full()) return;
        words.add(w);
        now = "";
        show();
        changed.run();
    }

    /** Takes the last word away again. */
    void drop() {
        words.remove(words.size() - 1);
        show();
    }

    /** Whatever comes or goes above, the letters stay under the fingers. So a page that doesn't fit moves at the top. */
    void keep(LinearLayout page) {
        page.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            if (ob > ot && b - t != ob - ot && page.getParent() instanceof ScrollView s) s.scrollTo(0, b - t);
        });
    }

    /** The button that goes on can be below the edge by the time that all words are there. */
    static void reach(View button) {
        button.post(() -> button.requestRectangleOnScreen(new Rect(0, 0, button.getWidth(), button.getHeight() + Look.dp(button.getContext(), 18)), true));
    }

    /** Begins again. */
    void clear() {
        words.clear();
        now = "";
        show();
        changed.run();
    }

    private static List<String> from(String start) {
        int i = Arrays.binarySearch(list, start), k = i < 0 ? -i - 1 : i;
        List<String> out = new ArrayList<>();
        for (; k < list.length && list[k].startsWith(start); k++) out.add(list[k]);
        return out;
    }

    private void show() {
        List<String> can = full() ? List.of() : from(now);
        for (int i = 0; i < 3; i++) {
            boolean there = !now.isEmpty() && i < can.size() && can.size() <= 60;
            offers[i].setText(there ? can.get(i) : "");
            offers[i].setTextSize(16);
            fit(part(on, this, 3) - Look.dp(on, 16), offers[i]);
            offers[i].setVisibility(there ? VISIBLE : INVISIBLE);
        }
        boolean[] next = new boolean[26];
        for (String w : can) if (w.length() > now.length()) next[w.charAt(now.length()) - 'a'] = true;
        for (int i = 0; i < 26; i++) {
            keys[i].setAlpha(next[i] ? 1 : .32f);
        }
        String[] w = words.toArray(new String[0]);
        // Most keys have 12 words. There are places for 24 once somebody goes on.
        int[] at = new int[asked != null ? most() : more() ? 24 : 12];
        for (int i = 0; i < at.length; i++) at[i] = asked == null ? i + 1 : asked[i];
        fill(on, grid, at, i -> i < w.length ? w[i] : i == w.length ? now : "", w.length);
    }

    /** How wide each of `n` things in a row is. */
    private static float part(Context on, View row, int n) {
        int all = row.getWidth() > 0 ? row.getWidth() : on.getResources().getDisplayMetrics().widthPixels - Look.dp(on, 44);
        return (all - (n - 1) * Look.dp(on, 6)) / (float) n;
    }

    /** A long word in large letters gets as small as its place needs, and its number with it. */
    private static void fit(float room, TextView... in) {
        float wide = 2;
        for (TextView t : in) wide += t.getPaint().measureText(t.getText().toString());
        if (wide > room) for (TextView t : in) t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, t.getTextSize() * room / wide);
    }

    interface Cells { String at(int i); }

    /** Numbered words. All of a key’s stand as on paper, in two columns from top to bottom, and the three that are asked for stand in a row. The one at `here` is being written. */
    static void fill(Context on, LinearLayout grid, int[] numbers, Cells words, int here) {
        grid.removeAllViews();
        boolean small = numbers.length > 12 || low(on) && numbers.length > 3;
        boolean all = numbers.length > 3;
        int across = all ? 2 : 3, down = (numbers.length + across - 1) / across;
        LinearLayout r = Look.add(grid, Look.row(on), 0);
        LinearLayout[] columns = new LinearLayout[all ? 2 : 0];
        for (int i = 0; i < columns.length; i++) {
            Look.add(r, columns[i] = Look.column(on), 0, 0, 1);
            if (i > 0) ((LayoutParams) columns[i].getLayoutParams()).leftMargin = Look.dp(on, 6);
        }
        for (int i = 0; i < numbers.length; i++) {
            LinearLayout c = Look.row(on);
            c.setMinimumHeight(Look.dp(on, small ? 30 : 44));
            c.setPadding(Look.dp(on, 9), 0, Look.dp(on, 4), 0);
            var shape = Look.round(on.getColor(R.color.side), Look.dp(on, 11));
            shape.setStroke(Look.dp(on, i == here ? 2 : 1), on.getColor(i == here ? R.color.accent : R.color.line));
            c.setBackground(shape);
            String w = words.at(i);
            TextView n = Look.text(on, numbers[i] + " ", small ? 12 : 13, R.color.dim);
            c.addView(n);
            TextView t = Look.weight(Look.text(on, w, small ? 14 : 16, R.color.ink), 500);
            t.setSingleLine();
            fit(part(on, grid, across) - c.getPaddingLeft() - c.getPaddingRight(), n, t);
            c.addView(t);
            c.setContentDescription("Word " + numbers[i] + (w.isEmpty() ? i == here ? ", current" : ", empty" : ", " + w));
            // A little more room after every third row.
            if (all) Look.add(columns[i / down], c, i % down == 0 ? 0 : i % down % 3 == 0 ? 14 : 6);
            else {
                Look.add(r, c, 0, 0, 1);
                if (i > 0) ((LayoutParams) c.getLayoutParams()).leftMargin = Look.dp(on, 6);
            }
        }
    }
}
