package org.avilalabs.allodialmessages;

import android.graphics.BlendMode;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.text.StaticLayout;
import android.view.View;
import java.util.Random;

/** A bubble with words in it. If it was sent hidden, dust lies over it until somebody rubs it off. */
final class Words extends View {
    private static final int SOME = 7;

    private final Ink ink;
    private final Line line;
    private final RectF r = new RectF();
    private final Paint thin = new Paint(Paint.ANTI_ALIAS_FLAG);
    private Unit u;
    private StaticLayout text;
    private boolean card, faint;
    /** In a bubble with something over it, where the words begin, or -1. */
    private int from = -1;

    // the dust
    private final Paint speck = new Paint(Paint.ANTI_ALIAS_FLAG), hole = new Paint(Paint.ANTI_ALIAS_FLAG);
    private float[][] specks;
    private final float[] rubbed = new float[240];
    private int rubs;
    private boolean covered, going;
    private final Spring open = new Spring(0, .004f, v -> invalidate());
    private long began;

    Words(Line line, Ink ink) {
        super(line.getContext());
        this.line = line;
        this.ink = ink;
        thin.setStyle(Paint.Style.STROKE);
        thin.setStrokeWidth(ink.d);
        thin.setColor(ink.line);
        speck.setStrokeCap(Paint.Cap.ROUND);
        open.like(.5f, 1);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** With something over it that takes this much of the bubble. */
    void set(Unit u, int most, int from) {
        this.from = from;
        set(u, most);
    }

    void from(int y) { from = y; }

    /** How large the bubble has to be for the words alone. */
    int wide() { return Ink.wide(text) + 2 * pad(); }

    int high() { return u.w.words.isEmpty() ? 0 : Math.round(text.getHeight() + 2 * up()); }

    void set(Unit u, int most) {
        boolean other = this.u == null || !this.u.key.equals(u.key);
        this.u = u;
        faint = from < 0 && !u.n.is("text");
        card = faint || u.w.emoji == 0;
        text = faint ? Ink.lay(u.n.text, ink.quote, most - pad() * 2, 0) : u.w.lay(ink, most - pad() * 2);
        boolean cover = u.w.hidden();
        if (cover && !covered || other) {
            rubs = 0;
            going = false;
            open.set(0);
            specks = null;
        }
        if (!cover && covered && !going && !other) going = true;
        covered = cover || going && !other;
        requestLayout();
        invalidate();
    }

    private int pad() { return Math.round((card ? 13.5f : 2) * ink.d); }

    private float up() { return (card ? 8.5f : 1) * ink.d; }

    /** Alone they stand in the middle, and under something else at its side. */
    private float x(RectF r) {
        float w = Ink.wide(text);
        return from < 0 ? r.left + (r.width() - w) / 2 : Both.back(text) ? r.right - pad() - w : r.left + pad();
    }

    private float y(RectF r) { return from < 0 ? r.top + (r.height() - text.getHeight()) / 2 : r.top + from + up(); }

    @Override protected void onMeasure(int w, int h) {
        if (from >= 0) {
            setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h));
            return;
        }
        setMeasuredDimension(Math.max(Ink.wide(text) + 2 * pad(), Math.round((card ? 40 : 0) * ink.d)),
            Math.round(text.getHeight() + 2 * up()));
    }

    /** Whether the hidden words are still covered. */
    boolean covered() { return covered && !going; }

    @Override protected void onDraw(Canvas c) {
        r.set(0, 0, getWidth(), getHeight());
        draw(c, r, 1, 0, null, 0, 0);
    }

    /**
     * Draws it into any place. While it is on its way from the field, `p` goes from 0 to 1, `start` is the color of the field, and
     * the words begin at `x` and `y` in it.
     */
    void draw(Canvas c, RectF r, float p, int start, StaticLayout before, float x, float y) {
        boolean mine = u.n.mine;
        if (card && from < 0) {
            if (faint) {
                RectF in = new RectF(r);
                in.inset(ink.d / 2, ink.d / 2);
                ink.bubble(c, in, mine, u.above, u.below, 0, thin);
            } else {
                int color = mine ? ink.accent : ink.on;
                ink.fill.setColor(p < 1 ? Look.mix(start, color, Look.clamp(p * 3.4f, 0, 1)) : color);
                ink.bubble(c, r, mine, u.above, u.below, u.below ? 0 : Look.clamp(p * 2 - 1, 0, 1), ink.fill);
            }
        }
        float tx = x(r), ty = y(r);
        if (p < 1 && before != null) {
            // The words of the field and those of the bubble lie over each other for a moment.
            float q = Look.clamp(p * 4.2f - .25f, 0, 1), bx = r.left + x, by = r.top + y;
            bx += (tx - bx) * p;
            by += (ty - by) * p;
            fade(c, before, bx, by, 1 - q);
            fade(c, text, bx, by, q);
            return;
        }
        if (covered) {
            dust(c, r, tx, ty);
            return;
        }
        c.save();
        c.translate(tx, ty);
        text.draw(c);
        c.restore();
    }

    private void fade(Canvas c, StaticLayout l, float x, float y, float a) {
        if (a <= 0) return;
        c.save();
        c.translate(x, y);
        if (a < 1) c.saveLayerAlpha(-ink.d * 4, -ink.d * 4, l.getWidth() + ink.d * 4, l.getHeight() + ink.d * 4, Math.round(255 * a));
        l.draw(c);
        c.restore();
    }

    // -- dust

    private void dust(Canvas c, RectF r, float tx, float ty) {
        float o = open.now(), w = r.width(), h = r.height();
        c.save();
        c.translate(tx, ty);
        text.draw(c);
        c.restore();
        if (o >= .995f) {
            covered = going = false;
            return;
        }
        if (specks == null) {
            int n = (int) Look.clamp(w * h / (ink.d * ink.d * 13), 60, 2600) / SOME;
            Random random = new Random(u.key.hashCode());
            specks = new float[SOME][n * 4];
            for (float[] s : specks) for (int i = 0; i < s.length; i++) s[i] = random.nextFloat();
            began = getDrawingTime();
        }
        c.saveLayer(r.left - ink.d * 8, r.top - ink.d, r.right + ink.d * 8, r.bottom + ink.d, null);
        ink.fill.setColor(u.n.mine ? ink.accent : ink.on);
        ink.bubble(c, r, u.n.mine, u.above, u.below, u.below ? 0 : 1, ink.fill);
        float t = (getDrawingTime() - began) / 1000f;
        speck.setColor(u.n.mine ? ink.onAccent : ink.mid);
        float[] at = new float[specks[0].length / 2];
        for (int k = 0; k < SOME; k++) {
            float[] s = specks[k];
            for (int i = 0, j = 0; i < s.length; i += 4, j += 2) {
                float dx = (float) Math.sin(t * (.5f + s[i + 2]) + s[i + 3] * 6.3f), dy = (float) Math.cos(t * (.4f + s[i + 3]) + s[i + 2] * 6.3f);
                at[j] = r.left + s[i] * w + dx * ink.d * 3.4f + (s[i] - .5f) * o * w * .5f;
                at[j + 1] = r.top + s[i + 1] * h + dy * ink.d * 2.6f + (s[i + 1] - .5f) * o * h * .9f;
            }
            float glow = .5f + .5f * (float) Math.sin(t * 2.2f + k * 6.28f / SOME);
            speck.setAlpha((int) (255 * (.22f + .7f * glow) * (1 - o)));
            speck.setStrokeWidth(ink.d * (1.05f + .9f * k / SOME));
            c.drawPoints(at, speck);
        }
        hole.setBlendMode(BlendMode.DST_OUT);
        float reach = 21 * ink.d;
        hole.setShader(new RadialGradient(0, 0, reach, new int[] {-1, -1, 0x00ffffff}, new float[] {0, .55f, 1}, Shader.TileMode.CLAMP));
        for (int i = 0; i < rubs; i++) {
            c.save();
            c.translate(r.left + rubbed[2 * i], r.top + rubbed[2 * i + 1]);
            float big = 1 + o * 5;
            c.scale(big, big);
            c.drawCircle(0, 0, reach, hole);
            c.restore();
        }
        if (o > 0) {
            hole.setShader(null);
            hole.setColor(Look.mix(0x00ffffff, -1, o));
            c.drawRect(r.left - ink.d * 8, r.top, r.right + ink.d * 8, r.bottom, hole);
        }
        c.restore();
        if (Look.moves()) postInvalidateOnAnimation();
    }

    /** A finger goes over it. True if that was enough. */
    boolean rub(float x, float y) {
        if (!covered || going) return false;
        if (rubs > 0 && Math.hypot(rubbed[2 * rubs - 2] - x, rubbed[2 * rubs - 1] - y) < 7 * ink.d) return false;
        if (rubs * 2 + 1 < rubbed.length) {
            rubbed[2 * rubs] = x;
            rubbed[2 * rubs + 1] = y;
            rubs++;
        }
        invalidate();
        // Counted on a coarse net.
        int free = 0, all = 0;
        for (float a = 0; a < getWidth(); a += 14 * ink.d) for (float b = 0; b < getHeight(); b += 14 * ink.d) {
            all++;
            for (int i = 0; i < rubs; i++) if (Math.hypot(rubbed[2 * i] - a, rubbed[2 * i + 1] - b) < 19 * ink.d) {
                free++;
                break;
            }
        }
        if (free < all * .42f && rubs * 2 + 1 < rubbed.length) return false;
        uncover();
        return true;
    }

    void uncover() {
        going = true;
        open.go(1);
        if (!Look.moves()) covered = going = false;
        Look.tick(this);
        line.uncovered();
    }

    /** The link at this place, or null. */
    String link(float x, float y) {
        if (u.w.links.length == 0 || covered()) return null;
        r.set(0, 0, getWidth(), getHeight());
        float tx = x(r), ty = y(r);
        int row = text.getLineForVertical((int) (y - ty));
        if (y < ty || y > ty + text.getHeight() || x - tx < text.getLineLeft(row) - 6 * ink.d || x - tx > text.getLineRight(row) + 6 * ink.d)
            return null;
        int at = text.getOffsetForHorizontal(row, x - tx);
        for (int i = 0; i < u.w.links.length; i += 2) if (at >= u.w.links[i] && at <= u.w.links[i + 1]) return u.w.link(i);
        return null;
    }
}
