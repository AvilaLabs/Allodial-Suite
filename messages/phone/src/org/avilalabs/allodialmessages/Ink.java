package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.util.TypedValue;

/** The pens of a conversation, and its shapes. Texts are laid out away from the screen, so nobody changes a pen after it was made. */
final class Ink {
    final int main, on, ink, mid, dim, line, accent, onAccent, red;
    /** What stands in a bubble: mine, theirs, and large emoji. */
    final TextPaint mine, theirs, large;
    final TextPaint small, smallMid, tiny, quote, bold;
    final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    final float d;
    private final Path path = new Path();
    private final RectF arc = new RectF();

    Ink(Context c) {
        d = c.getResources().getDisplayMetrics().density;
        main = c.getColor(R.color.main);
        on = c.getColor(R.color.on);
        ink = c.getColor(R.color.ink);
        mid = c.getColor(R.color.mid);
        dim = c.getColor(R.color.dim);
        line = c.getColor(R.color.line);
        accent = c.getColor(R.color.accent);
        onAccent = c.getColor(R.color.on_accent);
        red = c.getColor(R.color.red);
        mine = pen(c, 16.5f, onAccent, 400);
        theirs = pen(c, 16.5f, ink, 400);
        large = pen(c, 46, ink, 400);
        small = pen(c, 12, dim, 400);
        smallMid = pen(c, 12, mid, 550);
        tiny = pen(c, 11, dim, 400);
        quote = pen(c, 13.5f, dim, 400);
        bold = pen(c, 14, ink, 550);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
    }

    private static final java.util.concurrent.ConcurrentHashMap<Integer, Typeface> FACES = new java.util.concurrent.ConcurrentHashMap<>();

    static TextPaint pen(Context c, float sp, int color, int weight) {
        TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        Typeface t = FACES.get(weight);
        p.setTypeface(t == null ? c.getResources().getFont(R.font.inter) : t);
        if (t == null) {
            if (weight != 400) p.setFontVariationSettings("'wght' " + weight);
            FACES.put(weight, p.getTypeface());
        }
        p.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, c.getResources().getDisplayMetrics()));
        p.setColor(color);
        return p;
    }

    static StaticLayout lay(CharSequence s, TextPaint p, int width, int most) {
        StaticLayout.Builder b = StaticLayout.Builder.obtain(s, 0, s.length(), p, Math.max(1, width))
            .setLineSpacing(0, 1.16f).setIncludePad(false).setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY)
            .setUseLineSpacingFromFallbacks(true);
        if (most > 0) b.setMaxLines(most).setEllipsize(android.text.TextUtils.TruncateAt.END);
        return b.build();
    }

    /** The longest line. A bubble isn't wider than what it says. */
    static int wide(Layout l) {
        float w = 0;
        for (int i = 0; i < l.getLineCount(); i++) w = Math.max(w, l.getLineMax(i));
        return (int) Math.ceil(w);
    }

    /**
     * A bubble. On the side of the one who wrote it, corners between messages that belong together are tight, and the last one has
     * a tail.
     */
    void bubble(Canvas c, RectF r, boolean mine, boolean above, boolean below, float tail, Paint p) {
        shape(path, r, mine, above, below, tail);
        c.drawPath(path, p);
    }

    void shape(Path q, RectF r, boolean mine, boolean above, boolean below, float tail) {
        float most = Math.min(r.height() / 2, r.width() / 2), a = Math.min(19 * d, most), t = Math.min(6 * d, most);
        float tr = mine && above ? t : a, br = mine && below ? t : a, tl = !mine && above ? t : a, bl = !mine && below ? t : a;
        q.rewind();
        q.moveTo(r.left + tl, r.top);
        q.lineTo(r.right - tr, r.top);
        corner(q, r.right - 2 * tr, r.top, tr, -90);
        if (mine && tail > 0) {
            float s = tail * d, x = r.right, y = r.bottom;
            q.lineTo(x, y - a);
            q.cubicTo(x, y - a * .45f, x + .6f * s, y - 2.2f * s, x + 5.6f * s, y - .2f * s);
            q.cubicTo(x + 6 * s, y, x + 5.6f * s, y + .2f * s, x + 5 * s, y + .15f * s);
            q.cubicTo(x + .8f * s, y - .1f * s, x - 2.4f * s, y - 1.7f * s, x - 4.6f * s, y - 3.4f * s);
            q.cubicTo(x - 7.5f * s, y - 1.2f * s, x - 11 * s, y, x - a, y);
        } else corner(q, r.right - 2 * br, r.bottom - 2 * br, br, 0);
        if (!mine && tail > 0) {
            float s = tail * d, x = r.left, y = r.bottom;
            q.lineTo(x + a, y);
            q.cubicTo(x + 11 * s, y, x + 7.5f * s, y - 1.2f * s, x + 4.6f * s, y - 3.4f * s);
            q.cubicTo(x + 2.4f * s, y - 1.7f * s, x - .8f * s, y - .1f * s, x - 5 * s, y + .15f * s);
            q.cubicTo(x - 5.6f * s, y + .2f * s, x - 6 * s, y, x - 5.6f * s, y - .2f * s);
            q.cubicTo(x - .6f * s, y - 2.2f * s, x, y - a * .45f, x, y - a);
        } else corner(q, r.left, r.bottom - 2 * bl, bl, 90);
        corner(q, r.left, r.top, tl, 180);
        q.close();
    }

    private void corner(Path q, float x, float y, float r, float from) {
        arc.set(x, y, x + 2 * r, y + 2 * r);
        q.arcTo(arc, from, 90);
    }
}
