package org.avilalabs.allodialmessages;

import android.graphics.Canvas;
import android.graphics.RectF;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Whether it is really them: you ask, they confirm it on their own device, and you know. */
final class Prove {
    private Prove() { }

    static void ask(MainActivity on, int n, String who) {
        Sheet s = new Sheet(on, "Check that it's really " + who);
        s.in.addView(new Way(on, who), 2, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Look.dp(on, 132)));
        ((LinearLayout.LayoutParams) s.in.getChildAt(2).getLayoutParams()).topMargin = Look.dp(on, 14);
        org.json.JSONObject p = Person.find(on.state(), n);
        Look.add(s.in, Look.text(on, who + " confirms it with their key. Somebody who only has " + who + "'s phone can't."
            + (known(p) ? "" : " Compare the four words with " + who + " as well. Only that shows whose key it is."), 15, R.color.mid), 12);
        Look.add(s.in, Look.text(on, "Ask what you want to be sure of, like \"Is this your new number?\"", 15, R.color.mid), 10);
        EditText e = Look.add(s.in, Look.field(on, "Your question", false), 14);
        // A long question goes on in the next line, so that all of it can be read before it is asked.
        e.setHorizontallyScrolling(false);
        e.setMaxLines(4);
        TextView t = Look.add(s.in, Look.text(on, "", 14, R.color.dim), 8);
        t.setVisibility(View.GONE);
        e.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence x, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence x, int a, int b, int c) { }
            @Override public void afterTextChanged(Editable x) {
                String now = x.toString();
                on.act(() -> Core.json("plain", now), r -> {
                    boolean same = r.optString("text").equals(now.trim());
                    t.setText(same ? "" : "Their key can only show it like this: " + r.optString("text"));
                    t.setVisibility(same ? View.GONE : View.VISIBLE);
                });
            }
        });
        Look.add(s.in, Look.pill(on, Look.FULL, "Ask " + who, () -> on.act(() -> Core.json("ask", n, e.getText()), r -> s.close())), 14);
    }

    /** Whether they met or compared the words. Before that, an answer only shows that it is the same key as always. */
    static boolean known(org.json.JSONObject p) { return p != null && (p.optBoolean("met") || p.optBoolean("compared")); }

    /** The three steps, one after the other. */
    static final class Way extends View {
        private final Ink ink;
        private final String[] says;
        private final Spring[] step = new Spring[3];

        Way(MainActivity on, String who) {
            super(on);
            ink = new Ink(on);
            says = new String[] {"You ask", (who.length() > 9 ? "They confirm" : who + " confirms"), "You know"};
            setContentDescription("You ask. " + who + " confirms it with their key. Then you know.");
            for (int i = 0; i < 3; i++) (step[i] = new Spring(0, .003f, v -> invalidate())).like(.46f, .66f);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            for (int i = 0; i < 3; i++) {
                Spring s = step[i];
                if (!Look.moves()) s.set(1);
                else postDelayed(() -> s.go(1), 260 + i * 420L);
            }
        }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth(), d = ink.d, y = 46 * d, x0 = w / 6;
            for (int i = 0; i < 2; i++) {
                float a = x0 + i * w / 3 + 41 * d, b = x0 + (i + 1) * w / 3 - 41 * d, v = Look.clamp(step[i + 1].now(), 0, 1);
                ink.fill.setColor(ink.line);
                for (float x = a; x <= b + 1; x += 7 * d) {
                    ink.fill.setColor(x <= a + (b - a) * v && v > 0 ? ink.accent : ink.line);
                    c.drawCircle(x, y, 1.5f * d, ink.fill);
                }
            }
            for (int i = 0; i < 3; i++) {
                float v = step[i].now(), a = Look.clamp(v, 0, 1), x = x0 + i * w / 3;
                c.save();
                float k = .8f + .2f * v;
                c.scale(k, k, x, y);
                switch (i) {
                    case 0 -> bubble(c, x, y, a);
                    case 1 -> device(c, x, y, a);
                    default -> known(c, x, y, a);
                }
                c.restore();
                String t = says[i];
                ink.smallMid.setColor(Look.mix(ink.dim, ink.ink, a));
                float s = ink.smallMid.getTextSize();
                ink.smallMid.setTextSize(13.5f * getResources().getDisplayMetrics().scaledDensity);
                float half = Math.min(ink.smallMid.measureText(t) / 2, w / 6);
                c.drawText(t, x - half, y + 60 * d, ink.smallMid);
                ink.smallMid.setTextSize(s);
            }
        }

        private void bubble(Canvas c, float x, float y, float a) {
            float d = ink.d;
            ink.fill.setColor(Look.mix(ink.on, ink.accent, a));
            ink.bubble(c, new RectF(x - 28 * d, y - 21 * d, x + 28 * d, y + 21 * d), true, false, false, 1, ink.fill);
            ink.bold.setColor(Look.mix(ink.dim, ink.onAccent, a));
            float s = ink.bold.getTextSize();
            ink.bold.setTextSize(24 * d);
            c.drawText("?", x - ink.bold.measureText("?") / 2, y + 8.5f * d, ink.bold);
            ink.bold.setTextSize(s);
            ink.bold.setColor(ink.ink);
        }

        /** Something small with a screen of its own and one button, which goes down. */
        private void device(Canvas c, float x, float y, float a) {
            float d = ink.d, press = (float) Math.sin(Math.PI * Look.clamp(a, 0, 1)) * 2.5f * d;
            ink.fill.setColor(ink.ink);
            c.drawRoundRect(x - 23 * d, y - 34 * d, x + 23 * d, y + 34 * d, 11 * d, 11 * d, ink.fill);
            ink.fill.setColor(ink.main);
            c.drawRoundRect(x - 16 * d, y - 27 * d, x + 16 * d, y + 5 * d, 5 * d, 5 * d, ink.fill);
            ink.fill.setColor(ink.dim);
            for (int i = 0; i < 3; i++) c.drawRoundRect(x - 11 * d, y + (-21 + 7.5f * i) * d, x + (i == 2 ? 1 : 11) * d, y + (-18.5f + 7.5f * i) * d, d, d, ink.fill);
            ink.fill.setColor(Look.mix(ink.mid, ink.accent, a));
            c.drawCircle(x, y + 19 * d + press * .3f, 8 * d - press * .4f, ink.fill);
        }

        private void known(Canvas c, float x, float y, float a) {
            float d = ink.d;
            ink.fill.setColor(Look.mix(ink.on, ink.accent, a));
            c.drawCircle(x, y, 27 * d, ink.fill);
            check(c, x, y, 13 * d, a, Look.mix(ink.dim, ink.onAccent, a), ink);
        }
    }

    /** A check that is written as `a` goes from 0 to 1. */
    static void check(Canvas c, float x, float y, float r, float a, int color, Ink ink) {
        float ax = x - r * .78f, ay = y + r * .06f, bx = x - r * .2f, by = y + r * .62f, ex = x + r * .85f, ey = y - r * .6f, p = Look.clamp(a * 3, 0, 1),
            q = Look.clamp(a * 1.5f - .5f, 0, 1);
        if (a <= 0) return;
        ink.stroke.setColor(color);
        ink.stroke.setStrokeWidth(r * .3f);
        c.drawLine(ax, ay, ax + (bx - ax) * p, ay + (by - ay) * p, ink.stroke);
        if (q > 0) c.drawLine(bx, by, bx + (ex - bx) * q, by + (ey - by) * q, ink.stroke);
    }
}
