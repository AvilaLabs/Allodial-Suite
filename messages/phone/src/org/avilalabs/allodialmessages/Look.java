package org.avilalabs.allodialmessages;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.animation.PathInterpolator;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** The few shapes that everything is made of. */
final class Look {
    static final int FULL = 0, SOFT = 1, PLAIN = 2;
    /** Fast at first and then calm. Everything that moves by itself uses it. */
    static final PathInterpolator EASE = new PathInterpolator(.2f, .8f, .2f, 1);
    static final int SHORT = 160;

    private Look() { }

    static int dp(Context c, float n) { return Math.round(n * c.getResources().getDisplayMetrics().density); }

    /** False if the person has turned motion off for the whole phone. */
    static boolean moves() { return ValueAnimator.areAnimatorsEnabled(); }

    static LinearLayout column(Context c) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    static LinearLayout row(Context c) {
        LinearLayout l = new LinearLayout(c);
        l.setGravity(Gravity.CENTER_VERTICAL);
        l.setBaselineAligned(false);
        return l;
    }

    static ScrollView scroll(View in) {
        ScrollView s = new ScrollView(in.getContext());
        s.setFillViewport(true);
        s.setClipToPadding(false);
        s.setVerticalScrollBarEnabled(false);
        s.setDefaultFocusHighlightEnabled(false);
        s.addView(in);
        return s;
    }

    static <V extends View> V add(LinearLayout to, V v, int above) {
        return add(to, v, above, LayoutParams.MATCH_PARENT, 0);
    }

    static <V extends View> V add(LinearLayout to, V v, int above, int width, float weight) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(width, LayoutParams.WRAP_CONTENT, weight);
        p.topMargin = dp(to.getContext(), above);
        to.addView(v, p);
        return v;
    }

    static TextView text(Context c, CharSequence words, float size, int color) {
        TextView t = new TextView(c);
        t.setText(words);
        t.setTextSize(size);
        t.setTextColor(c.getColor(color));
        t.setLineSpacing(0, 1.18f);
        return t;
    }

    private static final android.util.SparseArray<Typeface> FACES = new android.util.SparseArray<>();

    static TextView weight(TextView t, int n) {
        Typeface f = FACES.get(n);
        if (f == null) {
            // Each of them is made once. To make it for every line of words takes longer than to draw the page.
            t.setFontVariationSettings("'wght' " + n);
            FACES.put(n, t.getPaint().getTypeface());
        } else t.setTypeface(f);
        return t;
    }

    static TextView title(Context c, CharSequence words) {
        TextView t = weight(text(c, words, 30, R.color.ink), 320);
        t.setLetterSpacing(-0.025f);
        t.setLineSpacing(0, 1.05f);
        t.setAccessibilityHeading(true);
        return t;
    }

    static GradientDrawable round(int color, float radius) {
        GradientDrawable d = new GradientDrawable();
        d.setCornerRadius(radius);
        d.setColor(color);
        return d;
    }

    /** Something to press, with the shape it has when it is pressed. */
    static void press(View v, GradientDrawable shape, float radius, Runnable tap) {
        int c = v.getContext().getColor(R.color.dim) & 0x40ffffff;
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(c), shape, round(-1, radius)));
        v.setOnClickListener(x -> tap.run());
    }

    static TextView pill(Context c, int kind, CharSequence words, Runnable tap) {
        TextView t = weight(text(c, words, 16, kind == FULL ? R.color.on_accent : R.color.ink), 550);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(c, 50));
        int side = dp(c, kind == PLAIN ? 14 : 22), up = dp(c, 10);
        t.setPadding(side, up, side, up);
        int back = kind == PLAIN ? 0 : c.getColor(kind == FULL ? R.color.accent : R.color.on);
        press(t, round(back, dp(c, 25)), dp(c, 25), tap);
        if (kind != PLAIN) gives(t);
        t.setAccessibilityDelegate(BUTTON);
        return t;
    }

    /** It gives way a little under the finger, and comes back when the finger leaves, wherever it was by then. */
    static void gives(View v) {
        if (!moves()) return;
        android.animation.StateListAnimator a = new android.animation.StateListAnimator();
        a.addState(new int[] {android.R.attr.state_pressed}, sized(v, .97f, 90));
        a.addState(new int[0], sized(v, 1, 220));
        v.setStateListAnimator(a);
    }

    private static android.animation.Animator sized(View v, float to, int time) {
        ValueAnimator a = android.animation.ObjectAnimator.ofPropertyValuesHolder(v,
            android.animation.PropertyValuesHolder.ofFloat(View.SCALE_X, to), android.animation.PropertyValuesHolder.ofFloat(View.SCALE_Y, to));
        a.setDuration(time).setInterpolator(EASE);
        return a;
    }

    /** Several lines that belong together, on a ground of their own. */
    static LinearLayout card(LinearLayout to, int above) {
        LinearLayout c = column(to.getContext());
        c.setBackground(round(to.getContext().getColor(R.color.side), dp(to.getContext(), 22)));
        c.setClipToOutline(true);
        return add(to, c, above);
    }

    /** A small heading over a card. */
    static TextView heading(LinearLayout to, CharSequence words, int above) {
        TextView t = add(to, weight(text(to.getContext(), words, 14, R.color.dim), 550), above);
        t.setPadding(dp(to.getContext(), 4), 0, 0, dp(to.getContext(), 8));
        t.setAccessibilityHeading(true);
        return t;
    }

    /** A line of a card: a drawing, what it is, a sentence about it or null, and what stands at the end or null. */
    static LinearLayout line(LinearLayout card, int icon, CharSequence words, CharSequence more, View end, Runnable tap) {
        Context c = card.getContext();
        LinearLayout r = row(c);
        r.setMinimumHeight(dp(c, 60));
        r.setPadding(dp(c, 16), dp(c, 11), dp(c, 16), dp(c, 11));
        if (icon != 0) {
            ImageView i = new ImageView(c);
            i.setImageDrawable(icon(c, icon, c.getColor(R.color.mid)));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(c, 24), dp(c, 24));
            p.rightMargin = dp(c, 15);
            r.addView(i, p);
        }
        LinearLayout t = column(c);
        add(t, text(c, words, 16.5f, R.color.ink), 0);
        if (more != null) add(t, text(c, more, 14, R.color.dim), 2);
        add(r, t, 0, 0, 1);
        if (end != null) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
            p.leftMargin = dp(c, 12);
            r.addView(end, p);
        }
        if (tap != null) {
            press(r, round(0, 0), 0, tap);
            r.setAccessibilityDelegate(BUTTON);
        }
        card.addView(r);
        return r;
    }

    static ImageView small(Context c, int icon, int color) {
        ImageView i = new ImageView(c);
        i.setImageDrawable(icon(c, icon, c.getColor(color)));
        i.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return i;
    }

    static android.graphics.drawable.Drawable icon(Context c, int id, int color) {
        android.graphics.drawable.Drawable d = c.getDrawable(id).mutate();
        d.setTint(color);
        return d;
    }

    /** A small drawing to press. It is 48 dp to the finger, however small it looks. */
    static ImageView button(Context c, int id, int color, CharSequence says, Runnable tap) {
        ImageView i = new ImageView(c);
        i.setImageDrawable(icon(c, id, color));
        i.setScaleType(ImageView.ScaleType.CENTER);
        i.setContentDescription(says);
        i.setTooltipText(says);
        i.setMinimumWidth(dp(c, 48));
        i.setMinimumHeight(dp(c, 48));
        press(i, round(0, dp(c, 24)), dp(c, 24), tap);
        i.setAccessibilityDelegate(BUTTON);
        return i;
    }

    /** One short tick in the hand. */
    static void tick(View v) {
        v.performHapticFeedback(android.os.Build.VERSION.SDK_INT >= 34 ? HapticFeedbackConstants.GESTURE_THRESHOLD_ACTIVATE
            : HapticFeedbackConstants.CLOCK_TICK);
    }

    static void thump(View v) { v.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); }

    static int mix(int a, int b, float f) {
        return Color.argb(Math.round(Color.alpha(a) + (Color.alpha(b) - Color.alpha(a)) * f), Math.round(Color.red(a)
            + (Color.red(b) - Color.red(a)) * f), Math.round(Color.green(a) + (Color.green(b) - Color.green(a)) * f),
            Math.round(Color.blue(a) + (Color.blue(b) - Color.blue(a)) * f));
    }

    static float clamp(float v, float a, float b) { return Math.max(a, Math.min(b, v)); }

    /** How far something gives way that is pulled past its end: less and less, and never more than about half of `most`. */
    static float rubber(float pull, float most) {
        float x = Math.abs(pull);
        return Math.signum(pull) * (1 - 1 / (x * .55f / most + 1)) * most;
    }

    static boolean light(Context c) { return c.getResources().getBoolean(R.bool.light); }

    static final View.AccessibilityDelegate BUTTON = new View.AccessibilityDelegate() {
        @Override public void onInitializeAccessibilityNodeInfo(View v,
            android.view.accessibility.AccessibilityNodeInfo i) {
            super.onInitializeAccessibilityNodeInfo(v, i);
            i.setClassName("android.widget.Button");
        }
    };

    static EditText field(Context c, String hint, boolean plain) {
        Field e = new Field((MainActivity) c);
        e.learns = () -> !plain;
        e.setHint(hint);
        e.setTextSize(16);
        e.setTextColor(c.getColor(R.color.ink));
        e.setInputType(InputType.TYPE_CLASS_TEXT
            | (plain ? InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS : InputType.TYPE_TEXT_FLAG_CAP_SENTENCES));
        e.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_ACTION_DONE);
        e.setMinHeight(dp(c, 48));
        e.setPadding(dp(c, 18), dp(c, 11), dp(c, 18), dp(c, 11));
        GradientDrawable shape = round(0, dp(c, 24));
        shape.setStroke(dp(c, 1), c.getColor(R.color.line));
        e.setBackground(shape);
        return e;
    }

    /** What is wrong with what stands in a field, under it, until the text changes. The field keeps what was put in. */
    static java.util.function.Consumer<String> wrong(LinearLayout to, EditText... fields) {
        TextView t = add(to, text(to.getContext(), "", 14.5f, R.color.red), 10);
        t.setVisibility(View.GONE);
        t.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        for (EditText e : fields) e.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence x, int a, int b, int c) { }
            @Override public void onTextChanged(CharSequence x, int a, int b, int c) { }
            @Override public void afterTextChanged(android.text.Editable x) { t.setVisibility(View.GONE); }
        });
        return why -> {
            t.setText(why);
            t.setVisibility(View.VISIBLE);
        };
    }

    /** Starts away from its place and goes there like on a spring. If it is still on its way when it is sent again, it goes on from there. */
    static void glide(View v, float dx, float dy) {
        if (!moves()) return;
        Spring[] s = (Spring[]) v.getTag(R.id.glide);
        if (s == null) {
            s = new Spring[] {new Spring(0, .5f, v::setTranslationX), new Spring(0, .5f, v::setTranslationY)};
            for (Spring one : s) one.like(.36f, .9f);
            v.setTag(R.id.glide, s);
        }
        float[] from = {dx + s[0].now(), dy + s[1].now()};
        for (int i = 0; i < 2; i++) {
            float speed = s[i].speed();
            s[i].set(from[i]);
            s[i].go(0, speed, null);
        }
    }

    /** Grows to its size from `from`. */
    static void pop(View v, float from) {
        if (!moves()) return;
        Spring s = (Spring) v.getTag(R.id.pop);
        if (s == null) {
            s = new Spring(1, .003f, x -> {
                v.setScaleX(x);
                v.setScaleY(x);
            });
            v.setTag(R.id.pop, s.like(.34f, .6f));
        }
        s.set(from);
        s.go(1);
    }

    /** Comes up a little and gets clear. If it is still on its way when something else happens, it goes on from there. */
    static void rise(View v, float from) {
        if (!moves()) return;
        v.setAlpha(0);
        v.setTranslationY(dp(v.getContext(), from));
        v.animate().alpha(1).translationY(0).setDuration(SHORT).setInterpolator(EASE);
    }
}
