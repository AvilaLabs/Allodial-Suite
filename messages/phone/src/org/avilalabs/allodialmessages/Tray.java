package org.avilalabs.allodialmessages;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;

/** The photos and videos that go with the next message. They lie over the field, and can be taken out again. */
final class Tray extends FrameLayout {
    static final int MOST = 20;
    private final MainActivity on;
    private final Ink ink;
    private final ArrayList<Pictures.Shot> all = new ArrayList<>();
    private final LinearLayout row, in;
    private final TextView size;
    private final Runnable changed;
    private Runnable hears;
    private boolean original;
    private final Spring open = new Spring(0, .003f, this::opened);

    Tray(MainActivity on, Ink ink, Runnable changed) {
        super(on);
        this.on = on;
        this.ink = ink;
        this.changed = changed;
        open.like(.3f, .9f);
        in = Look.column(on);
        row = Look.row(on);
        row.setPadding(Look.dp(on, 14), Look.dp(on, 6), Look.dp(on, 14), 0);
        HorizontalScrollView s = new HorizontalScrollView(on);
        s.setHorizontalScrollBarEnabled(false);
        s.addView(row);
        in.addView(s, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, Look.dp(on, 84)));
        size = Look.weight(Look.text(on, "", 14, R.color.accent), 550);
        size.setGravity(Gravity.CENTER_VERTICAL);
        size.setMinHeight(Look.dp(on, 44));
        size.setSingleLine();
        size.setPadding(Look.dp(on, 18), 0, Look.dp(on, 18), 0);
        size.setAccessibilityDelegate(Look.BUTTON);
        size.setOnClickListener(v -> {
            original = !original;
            says();
        });
        in.addView(size, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        addView(in, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        setVisibility(GONE);
    }

    private void opened(float v) {
        in.measure(MeasureSpec.makeMeasureSpec(Math.max(1, getRootView().getWidth()), MeasureSpec.EXACTLY), 0);
        getLayoutParams().height = Math.round(in.getMeasuredHeight() * Math.max(0, v));
        in.setAlpha(Look.clamp(v * 1.4f - .4f, 0, 1));
        setVisibility(v <= .001f ? GONE : VISIBLE);
        requestLayout();
    }

    void listen(Runnable r) { hears = r; }

    boolean isEmpty() { return all.isEmpty(); }

    /** Its place among those that were chosen, from 1, or 0. */
    int number(Uri u) {
        for (int i = 0; i < all.size(); i++) if (all.get(i).from.equals(u)) return i + 1;
        return 0;
    }

    void turn(Uri u) {
        int i = number(u);
        if (i > 0) out(all.get(i - 1));
        else add(u);
    }

    void add(Uri u) {
        if (number(u) > 0) return;
        if (all.size() == MOST) {
            on.tell("Up to " + MOST + " at once.");
            return;
        }
        String kind = on.getContentResolver().getType(u);
        Pictures.Shot s = new Pictures.Shot(u, kind != null && kind.startsWith("video/"));
        all.add(s);
        Small v = new Small(s);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(on, 76), Look.dp(on, 76));
        p.rightMargin = Look.dp(on, 8);
        row.addView(v, p);
        Look.pop(v, .6f);
        now();
        Pictures.ready(on, s, () -> {
            if (!all.contains(s)) return;
            if (s.bad) {
                out(s);
                on.tell(s.why);
                return;
            }
            v.look();
            says();
        });
    }

    private void out(Pictures.Shot s) {
        int i = all.indexOf(s);
        if (i < 0) return;
        all.remove(i);
        row.removeViewAt(i);
        now();
    }

    private void now() {
        says();
        if (all.isEmpty()) original = false;
        open.go(all.isEmpty() ? 0 : 1);
        changed.run();
        if (hears != null) hears.run();
    }

    /** All of them, and the tray is empty again. */
    ArrayList<Pictures.Shot> take() {
        ArrayList<Pictures.Shot> l = new ArrayList<>(all);
        for (Pictures.Shot s : l) s.original = original;
        all.clear();
        row.removeAllViews();
        now();
        return l;
    }

    private void says() {
        long less = 0, full = 0;
        boolean known = true, photo = false;
        for (Pictures.Shot s : all) {
            known &= s.done();
            photo |= !s.video;
            full += s.full;
            less += s.video || s.less == null ? s.full : s.less.length;
        }
        if (all.isEmpty()) return;
        String f = Storage.size(full), l = Storage.size(less);
        size.setText(!known ? "Getting ready" : !photo ? f : original ? "Original size, " + f : "Smaller, " + l);
        size.setClickable(known && photo);
        size.setTextColor(known && photo ? ink.accent : ink.dim);
        size.setContentDescription(!known || !photo ? size.getText() : original ? "Original size, " + f + ". Tap for smaller, " + l : "Smaller, " + l
            + ". Tap for the original size, " + f);
        // Both sizes stand there, so nobody has to try it out.
        if (known && photo) size.append(original ? "  \u00b7  Make smaller, " + l : "  \u00b7  Original size, " + f);
        if (known && photo) {
            android.text.SpannableString s = new android.text.SpannableString(size.getText());
            int at = s.toString().indexOf('\u00b7');
            s.setSpan(new android.text.style.ForegroundColorSpan(ink.dim), 0, at + 1, 0);
            size.setText(s);
        }
    }

    private final class Small extends View {
        private final Pictures.Shot s;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
        private final android.text.TextPaint words = Ink.pen(on, 11.5f, -1, 600);
        private Bitmap b;

        Small(Pictures.Shot s) {
            super(on);
            this.s = s;
            setBackground(Look.round(ink.on, Look.dp(on, 14)));
            setClipToOutline(true);
            setContentDescription(s.video ? "Video. Tap to remove" : "Photo. Tap to remove");
            setAccessibilityDelegate(Look.BUTTON);
            setOnClickListener(v -> out(s));
        }

        void look() {
            b = s.look;
            invalidate();
        }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth(), d = ink.d;
            if (b != null) {
                float f = Math.max(w / b.getWidth(), w / b.getHeight());
                Matrix m = new Matrix();
                m.setScale(f, f);
                m.postTranslate((w - f * b.getWidth()) / 2, (w - f * b.getHeight()) / 2);
                c.drawBitmap(b, m, p);
            }
            if (s.video && s.ms > 0) {
                String t = Voice.time(s.ms);
                p.setColor(0x88000000);
                c.drawRoundRect(5 * d, w - 22 * d, 17 * d + words.measureText(t), w - 5 * d, 9 * d, 9 * d, p);
                c.drawText(t, 11 * d, w - 9.5f * d, words);
            }
            float x = w - 14 * d, y = 14 * d, k = 3.6f * d;
            p.setColor(0xaa000000);
            c.drawCircle(x, y, 9 * d, p);
            p.setColor(-1);
            p.setStrokeWidth(1.7f * d);
            p.setStrokeCap(Paint.Cap.ROUND);
            c.drawLine(x - k, y - k, x + k, y + k, p);
            c.drawLine(x - k, y + k, x + k, y - k, p);
        }
    }
}
