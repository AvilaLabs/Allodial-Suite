package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.RectF;
import android.text.Layout;
import android.view.View;
import android.view.ViewGroup;

/** Photos or a file with what was written to them, in one bubble. */
final class Both extends ViewGroup {
    /** It lies over all of the bubble, so that something hidden is hidden as a whole. */
    final Words words;
    View top;
    private final Ink ink;
    private final RectF r = new RectF();
    private Unit u;
    private int wide;

    Both(Line line, Ink ink) {
        super(line.getContext());
        this.ink = ink;
        words = new Words(line, ink);
        setWillNotDraw(false);
        addView(words);
    }

    /** Whether this message needs more than its photo or its file. */
    static boolean is(Unit u) { return !u.w.words.isEmpty() || u.w.effect == Sky.HIDDEN; }

    void set(Unit u, View top, int most) {
        this.u = u;
        if (top != this.top) {
            empty();
            if (top.getParent() instanceof ViewGroup g) g.removeViewInLayout(top);
            top.setAlpha(1);
            top.setScaleX(1);
            top.setScaleY(1);
            top.setTranslationX(0);
            addViewInLayout(top, 0, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT), true);
            this.top = top;
        }
        // How wide the photo is decides how the words are laid out, and long words can make the frame of a file wider.
        int in = in();
        measure(top, most - 2 * in, MeasureSpec.AT_MOST);
        wide = top.getMeasuredWidth() + 2 * in;
        words.set(u, top instanceof Photos ? wide : most, 0);
        if (says() && !(top instanceof Photos)) wide = Math.min(most, Math.max(wide, words.wide()));
        requestLayout();
        invalidate();
    }

    private static void measure(View v, int w, int how) {
        v.measure(MeasureSpec.makeMeasureSpec(w, how), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
    }

    /** The photos can stand alone again. */
    void empty() {
        if (top != null) removeViewInLayout(top);
        top = null;
    }

    private boolean says() { return !u.w.words.isEmpty(); }

    /** A file stands in a frame of its own inside the bubble, and photos fill it up to the edge. */
    private int in() { return top instanceof Photos || !says() ? 0 : Math.round(5 * ink.d); }

    @Override protected void onMeasure(int a, int b) {
        int in = in();
        measure(top, wide - 2 * in, MeasureSpec.EXACTLY);
        int y = top.getMeasuredHeight() + in, h = y + words.high();
        words.from(y);
        if (top instanceof Photos p) p.more = h - y;
        words.measure(MeasureSpec.makeMeasureSpec(wide, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY));
        setMeasuredDimension(wide, h);
    }

    @Override protected void onLayout(boolean c, int l, int t, int r, int b) {
        int in = in();
        top.layout(in, in, in + top.getMeasuredWidth(), in + top.getMeasuredHeight());
        words.layout(0, 0, r - l, b - t);
    }

    @Override protected void onDraw(Canvas c) {
        if (!says()) return;
        r.set(0, 0, getWidth(), getHeight());
        ink.fill.setColor(u.n.mine ? ink.accent : ink.on);
        ink.bubble(c, r, u.n.mine, u.above, u.below, u.below ? 0 : 1, ink.fill);
    }

    /** Where the words begin, from the top of the bubble. */
    int split() { return says() ? words.getHeight() - words.high() : getHeight(); }

    static boolean back(Layout l) { return l.getLineCount() > 0 && l.getParagraphDirection(0) == Layout.DIR_RIGHT_TO_LEFT; }
}
