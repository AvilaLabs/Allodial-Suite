package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Insets;
import android.graphics.RenderEffect;
import android.graphics.Shader;
import android.os.Build;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;

/** A message that was held: it lifts off the page, which gets blurred, with the reactions over it and a menu under it. */
final class Lift extends FrameLayout implements Layer {
    private static final String[] MORE = ("\ud83d\ude00 \ud83d\ude04 \ud83d\ude05 \ud83e\udd23 \ud83d\ude0a \ud83d\ude0d \ud83e\udd70 \ud83d\ude18 "
        + "\ud83d\ude0b \ud83d\ude0e \ud83e\udd29 \ud83e\udd73 \ud83d\ude0f \ud83d\ude14 \ud83d\ude22 \ud83d\ude2d \ud83d\ude24 \ud83d\ude21 "
        + "\ud83e\udd2f \ud83d\ude33 \ud83e\udd75 \ud83e\udd76 \ud83d\ude31 \ud83e\udd17 \ud83e\udd14 \ud83e\udd2b \ud83d\ude36 \ud83d\ude10 "
        + "\ud83d\ude44 \ud83d\ude34 \ud83e\udd24 \ud83e\udd22 \ud83e\udd27 \ud83d\ude37 \ud83e\udd20 \ud83d\ude08 \ud83d\udc7b \ud83d\udc80 "
        + "\ud83e\udd16 \ud83d\ude3b \ud83d\ude48 \ud83d\ude49 \ud83d\ude4a \ud83d\udc4b \ud83d\udc4c \u270c\ufe0f \ud83e\udd1e \ud83e\udd18 "
        + "\ud83e\udd19 \ud83d\udc4f \ud83d\ude4c \ud83e\udd1d \ud83d\ude4f \ud83d\udcaa \ud83d\udc40 \ud83e\udde0 \ud83e\udec0 \ud83d\udc94 "
        + "\ud83d\udc95 \ud83d\udc99 \ud83d\udc9a \ud83d\udc9b \ud83e\udde1 \ud83d\udc9c \ud83d\udda4 \ud83e\udd0d \ud83d\udcaf \ud83d\udca5 "
        + "\ud83d\udca4 \ud83d\udd25 \u2728 \u2b50 \ud83c\udf08 \u2600\ufe0f \u2744\ufe0f \ud83c\udf89 \ud83c\udf88 \ud83c\udf81 \ud83c\udfc6 "
        + "\ud83c\udf82 \ud83c\udf55 \ud83c\udf54 \ud83c\udf7f \ud83c\udf69 \u2615 \ud83c\udf7a \ud83c\udf77 \ud83e\udd42 \ud83c\udf39 "
        + "\ud83c\udf3b \ud83c\udf40 \ud83d\udc36 \ud83d\udc31 \ud83e\udd8a \ud83d\udc3b \ud83e\udd84 \ud83d\udc1d \ud83d\ude80 \u2708\ufe0f "
        + "\ud83c\udfe1 \u23f0 \ud83d\udcf7 \ud83c\udfb5 \u2705 \u274c \u26a0\ufe0f").split(" ");

    private final Talk talk;
    private final MainActivity on;
    private final Ink ink;
    private final Line line;
    private final Note n;
    private final Runnable gone;
    private final View dim;
    private final ImageView bubble;
    private final LinearLayout bar, items;
    private final ScrollView menu;
    private final ArrayList<View> marks = new ArrayList<>();
    private final int edge;
    private float x0, y0, dx, dy, small = 1;
    private boolean closing, moved, laid;
    private int blurred = -1;
    private View under;
    private float firstX, firstY;
    private final Spring up = new Spring(0, .0015f, this::at);
    private final Spring[] pops = new Spring[7];

    Lift(Talk talk, Ink ink, Line line, Note n, Runnable gone) {
        super(talk.on);
        this.talk = talk;
        this.ink = ink;
        this.line = line;
        this.n = n;
        this.gone = gone;
        on = talk.on;
        edge = Look.dp(on, 10);
        setClipChildren(false);
        dim = new View(on);
        dim.setBackgroundColor(Look.light(on) ? 0x2e000000 : 0x80000000);
        dim.setOnClickListener(v -> close());
        dim.setContentDescription("Close");
        dim.setAlpha(0);
        addView(dim);

        View b = line.body;
        int[] at = new int[2], here = new int[2];
        line.getLocationInWindow(at);
        on.root().getLocationInWindow(here);
        x0 = at[0] - here[0] + b.getLeft() + b.getTranslationX() - edge;
        y0 = at[1] - here[1] + b.getTop() - edge;
        // Never larger than what can be drawn; a message of many pages is cut.
        int w = b.getWidth() + 2 * edge, h = Math.min(b.getHeight() + 2 * edge, 4000);
        Bitmap m = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(m);
        c.translate(edge, edge);
        b.draw(c);
        bubble = new ImageView(on);
        bubble.setImageBitmap(m);
        bubble.setPivotX(line.mine() ? w - edge : edge);
        bubble.setPivotY(0);
        bubble.setContentDescription(line.getContentDescription());
        addView(bubble, new LayoutParams(w, h));

        bar = Look.row(on);
        bar.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, 24)));
        bar.setElevation(Look.dp(on, 8));
        bar.setPadding(Look.dp(on, 4), Look.dp(on, 4), Look.dp(on, 4), Look.dp(on, 4));
        bar.setClipChildren(false);
        int one = Math.min(Look.dp(on, 48), (talk.width() - Look.dp(on, 30)) / 7);
        for (int i = 0; i < 7; i++) {
            View v;
            if (i < 6) {
                String s = Line.MARKS[i];
                TextView t = Look.text(on, s, 1, R.color.ink);
                t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, one * .54f);
                t.setGravity(Gravity.CENTER);
                t.setIncludeFontPadding(false);
                if (n.marks[0].equals(s)) t.setBackground(Look.round(ink.accent, one / 2f));
                t.setContentDescription(n.marks[0].equals(s) ? s + ", remove" : s);
                t.setOnClickListener(x -> mark(s));
                v = t;
            } else {
                v = Look.button(on, R.drawable.i_smile, ink.mid, "More reactions", this::others);
            }
            v.setAccessibilityDelegate(Look.BUTTON);
            bar.addView(v, new LinearLayout.LayoutParams(one, one));
            marks.add(v);
            View z = v;
            pops[i] = new Spring(0, .004f, s -> {
                z.setScaleX(Math.max(0, s));
                z.setScaleY(Math.max(0, s));
            });
            pops[i].like(.36f, .58f).set(0);
        }
        addView(bar, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));

        items = Look.column(on);
        items.setPadding(0, Look.dp(on, 6), 0, Look.dp(on, 6));
        items();
        // On a low screen it scrolls.
        menu = Look.scroll(items);
        menu.setFillViewport(false);
        menu.setBackground(Look.round(on.getColor(R.color.sheet), Look.dp(on, 24)));
        menu.setClipToOutline(true);
        menu.setElevation(Look.dp(on, 8));
        addView(menu, new LayoutParams(Look.dp(on, 244), LayoutParams.WRAP_CONTENT));
        bar.setAlpha(0);
        menu.setAlpha(0);
        up.like(.36f, .8f);
        on.open(this, this);
        b.setAlpha(0);
    }

    private void items() {
        long now = System.currentTimeMillis() / 1000;
        boolean own = n.mine && !n.opened, whole = n.e.optBoolean("whole"), sent = n.is("file") || n.is("voice");
        if (!n.is("taken") && !n.opened && !talk.closed()) item(R.drawable.i_reply, "Reply", () -> talk.answer(n), false);
        boolean said = !n.words.isEmpty();
        if (said) item(R.drawable.i_copy, "Copy", () -> {
            People.copy(on, n.words);
            on.tell("Copied");
        }, false);
        if ((said || n.is("file")) && own && n.e.optLong("until") > now) item(R.drawable.i_edit, n.is("file") && !said ? "Add a text" : "Edit", () -> talk.change(n), false);
        if (n.is("text") || sent && whole) item(R.drawable.i_forward, "Forward", () -> talk.forward(java.util.List.of(n)), false);
        if (sent && whole) item(R.drawable.i_save, "Save", () -> talk.save(n), false);
        if (talk.group() && talk.may("pin") && !n.is("taken") && !n.opened) {
            boolean is = talk.isPinned(n.id);
            item(R.drawable.i_pin, is ? "Unpin" : "Pin", () -> on.command("pin-message", talk.n, n.id, is ? 0 : 1), false);
        }
        if (n.effect > 0 && n.effect != Sky.HIDDEN) item(R.drawable.i_spark, "Play again", () -> talk.play(n.key, n.effect, true), false);
        if (talk.group() && own && n.e.optInt("of") > 0) item(R.drawable.i_checks, "Delivered to", () -> talk.delivered(n), false);
        item(R.drawable.i_select, "Select", () -> talk.choosing(line.u), false);
        // What it does to the other phone is said right there, and what only counts here stands apart from it.
        if ((n.is("text") || sent) && own && n.e.optLong("back_until") > now) {
            gap();
            item(R.drawable.i_undo, "Unsend", talk.group() ? "Remove it for everyone" : "Remove it from both phones", () -> talk.takeBack(n), true);
        }
        gap();
        item(R.drawable.i_trash, talk.alone() ? "Delete" : "Delete for me", () -> talk.delete(java.util.List.of(n)), true);
        // An admin can take away what somebody else wrote.
        if (talk.group() && !n.mine && !n.small() && !n.opened && talk.admin()) {
            item(R.drawable.i_trash, "Delete for everyone", "Remove it for everyone", () -> talk.deleteForAll(n), true);
        }
    }

    private void gap() {
        View v = new View(on);
        v.setBackgroundColor(ink.line);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, Math.max(1, Look.dp(on, .8f)));
        p.topMargin = p.bottomMargin = Look.dp(on, 5);
        items.addView(v, p);
    }

    private void item(int icon, String words, Runnable tap, boolean red) { item(icon, words, null, tap, red); }

    private void item(int icon, String words, String more, Runnable tap, boolean red) {
        android.text.SpannableString s = new android.text.SpannableString(more == null ? words : words + "\n" + more);
        if (more != null) {
            s.setSpan(new android.text.style.RelativeSizeSpan(.82f), words.length(), s.length(), 0);
            s.setSpan(new android.text.style.ForegroundColorSpan(ink.dim), words.length(), s.length(), 0);
        }
        TextView t = Look.text(on, s, 16, red ? R.color.red : R.color.ink);
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setMinHeight(Look.dp(on, 48));
        t.setPadding(Look.dp(on, 16), more == null ? 0 : Look.dp(on, 7), Look.dp(on, 16), more == null ? 0 : Look.dp(on, 7));
        t.setCompoundDrawablesRelativeWithIntrinsicBounds(Look.icon(on, icon, red ? ink.red : ink.mid), null, null, null);
        t.setCompoundDrawablePadding(Look.dp(on, 14));
        t.setAccessibilityDelegate(Look.BUTTON);
        Look.press(t, Look.round(0, 0), 0, () -> {
            close();
            tap.run();
        });
        Look.add(items, t, 0);
    }

    @Override public void fit(Insets b, int keys) { if (laid) requestLayout(); }

    @Override protected void onMeasure(int w, int h) {
        super.onMeasure(w, h);
        Insets in = on.bars();
        int most = MeasureSpec.getSize(h) - in.top - in.bottom - bar.getMeasuredHeight() - Look.dp(on, 32 + 44);
        if (menu.getMeasuredHeight() > most) menu.measure(MeasureSpec.makeMeasureSpec(menu.getMeasuredWidth(), MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(Math.max(Look.dp(on, 96), most), MeasureSpec.EXACTLY));
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        super.onLayout(changed, l, t, r, b);
        Insets in = on.bars();
        int gap = Look.dp(on, 8), side = Look.dp(on, 12), top = in.top + gap, foot = b - t - in.bottom - gap;
        int bh = bar.getHeight(), mh = menu.getHeight(), h = bubble.getHeight() - 2 * edge;
        float room = foot - top - bh - mh - 2 * gap;
        small = Math.min(1, Math.max(.2f, room / Math.max(1, h)));
        float high = h * small, y = Look.clamp(y0 + edge, top + bh + gap, foot - mh - gap - high);
        dy = y - edge - y0;
        boolean mine = line.mine();
        float left = x0 + edge, right = x0 + bubble.getWidth() - edge;
        dx = 0;
        float bx = Look.clamp(mine ? right - bar.getWidth() + gap : left - gap, side, r - l - side - bar.getWidth());
        float mx = Look.clamp(mine ? right - menu.getWidth() : left, side, r - l - side - menu.getWidth());
        bar.setX(bx);
        bar.setY(y - gap - bh);
        menu.setX(mx);
        menu.setY(y + high + gap);
        bar.setPivotX(mine ? bar.getWidth() - Look.dp(on, 20) : Look.dp(on, 20));
        bar.setPivotY(bh);
        menu.setPivotX(mine ? menu.getWidth() : 0);
        menu.setPivotY(0);
        if (laid) {
            at(up.now());
            return;
        }
        laid = true;
        at(0);
        up.go(1);
        if (n.is("taken")) bar.setVisibility(GONE);
        for (int i = 0; i < 7; i++) {
            Spring s = pops[line.mine() ? 6 - i : i];
            postDelayed(() -> s.go(1), 50 + i * 22L);
        }
    }

    private void at(float v) {
        float a = Look.clamp(v, 0, 1), s = 1 + (small - 1) * v;
        // A little more than its size on the way, so it comes towards the finger.
        if (!closing) s *= 1 + .045f * (float) Math.sin(Math.PI * Math.min(1, a));
        bubble.setX(x0 + dx * v);
        bubble.setY(y0 + dy * v + edge * (1 - s));
        bubble.setScaleX(s);
        bubble.setScaleY(s);
        dim.setAlpha(a);
        float b = Math.max(0, .35f + .65f * v);
        bar.setAlpha(Look.clamp(v * 2, 0, 1));
        bar.setScaleX(b);
        bar.setScaleY(b);
        menu.setAlpha(Look.clamp(v * 1.6f - .2f, 0, 1));
        menu.setScaleX(b);
        menu.setScaleY(b);
        if (Build.VERSION.SDK_INT >= 31 && Look.moves()) {
            int r = Math.round(a * 8) * Look.dp(on, 2);
            if (r != blurred) talk.view.setRenderEffect(r == 0 ? null : RenderEffect.createBlurEffect(r, r, Shader.TileMode.CLAMP));
            blurred = r;
        }
    }

    private void mark(String s) {
        Look.tick(this);
        talk.react(n, n.marks[0].equals(s) ? "" : s);
        close();
    }

    private void others() {
        close();
        Sheet s = new Sheet(on, "React with");
        int wide = 7;
        LinearLayout r = null;
        for (int i = 0; i < MORE.length; i++) {
            if (i % wide == 0) {
                r = Look.row(on);
                Look.add(s.in, r, i == 0 ? 10 : 0);
            }
            String e = MORE[i];
            TextView t = Look.text(on, e, 1, R.color.ink);
            t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, 27);
            t.setGravity(Gravity.CENTER);
            t.setAccessibilityDelegate(Look.BUTTON);
            Look.press(t, Look.round(0, Look.dp(on, 24)), Look.dp(on, 24), () -> {
                s.close();
                talk.react(n, e);
            });
            r.addView(t, new LinearLayout.LayoutParams(0, Look.dp(on, 48), 1));
        }
        for (int i = MORE.length; i % wide != 0; i++) r.addView(new View(on), new LinearLayout.LayoutParams(0, 1, 1));
    }

    /** The finger that held the message is still down. */
    void trail(float x, float y, boolean end) {
        if (closing) return;
        if (firstX == 0) {
            firstX = x;
            firstY = y;
        }
        if (Math.hypot(x - firstX, y - firstY) > Look.dp(on, 14)) moved = true;
        if (!moved) return;
        View now = null;
        for (View v : marks) if (over(v, x, y, Look.dp(on, 14))) now = v;
        for (int i = 0; i < items.getChildCount() && now == null; i++) if (over(items.getChildAt(i), x, y, 0)) now = items.getChildAt(i);
        if (now != under) {
            if (under != null) shown(under, false);
            under = now;
            if (now != null) {
                Look.tick(this);
                shown(now, true);
            }
        }
        if (end && under != null) {
            shown(under, false);
            under.performClick();
        }
    }

    private void shown(View v, boolean is) {
        int i = marks.indexOf(v);
        if (i >= 0) {
            pops[i].go(is ? 1.45f : 1);
            v.animate().translationY(is ? -Look.dp(on, 14) : 0).setDuration(110);
        } else v.setPressed(is);
    }

    private static boolean over(View v, float x, float y, int more) {
        int[] at = new int[2];
        v.getLocationOnScreen(at);
        return x >= at[0] && x <= at[0] + v.getWidth() && y >= at[1] - more && y <= at[1] + v.getHeight() + more;
    }

    @Override public void back() { close(); }

    @Override public void backAt(float p) { up.set(1 - .25f * p); }

    @Override public void backOff() { up.go(1); }

    @Override public boolean dispatchTouchEvent(MotionEvent m) { return !closing && super.dispatchTouchEvent(m); }

    void close() {
        if (closing) return;
        closing = true;
        on.closed(this);
        gone.run();
        up.like(.26f, 1).go(0, 0, () -> {
            if (Build.VERSION.SDK_INT >= 31) talk.view.setRenderEffect(null);
            if (line.body != null) line.body.setAlpha(1);
            on.over().removeView(this);
        });
    }
}
