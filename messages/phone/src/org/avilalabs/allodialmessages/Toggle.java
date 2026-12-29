package org.avilalabs.allodialmessages;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.LinearLayout;
import java.util.function.Consumer;

/** On or off. */
final class Toggle extends View {
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Spring at;
    private boolean is;

    private Toggle(Context c, boolean is) {
        super(c);
        this.is = is;
        at = new Spring(is ? 1 : 0, .004f, v -> invalidate());
        at.like(.3f, .78f);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** A line of a card that is switched on and off wherever it is pressed. */
    static Toggle line(LinearLayout card, int icon, String words, String more, boolean is, Consumer<Boolean> then) {
        Toggle t = new Toggle(card.getContext(), is);
        LinearLayout r = Look.line(card, icon, words, more, t, () -> {
            t.set(!t.is);
            Look.tick(t);
            then.accept(t.is);
        });
        r.setAccessibilityDelegate(new AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(v, i);
                i.setClassName("android.widget.Switch");
                i.setCheckable(true);
                i.setChecked(t.is);
            }
        });
        return t;
    }

    void set(boolean is) {
        this.is = is;
        at.go(is ? 1 : 0);
    }

    @Override protected void onMeasure(int w, int h) { setMeasuredDimension(Look.dp(getContext(), 48), Look.dp(getContext(), 30)); }

    @Override protected void onDraw(Canvas c) {
        float v = at.now(), h = getHeight(), w = getWidth(), in = h * .13f, r = h / 2 - in;
        Context x = getContext();
        p.setColor(Look.mix(Look.mix(x.getColor(R.color.on), x.getColor(R.color.dim), .45f), x.getColor(R.color.accent), Look.clamp(v, 0, 1)));
        c.drawRoundRect(0, 0, w, h, h / 2, h / 2, p);
        p.setColor(Look.light(x) ? -1 : Look.mix(0xfff4f4f4, 0xff0d0d0d, Look.clamp(v, 0, 1)));
        c.drawCircle(h / 2 + (w - h) * v, h / 2, r, p);
    }
}
