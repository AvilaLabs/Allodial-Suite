package org.avilalabs.allodialhandover;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.nio.charset.StandardCharsets;

/**
 * The page where somebody allows the other app its part of the key. Each app has one of its own with the name `Give`, which says what the
 * part can do. Any app can open it, but Android says which one did, and only one from the same maker gets anything.
 *
 * It has the colors of Allodial Key (web/keymark.css), in light surroundings too.
 */
public abstract class Allow extends Activity {
    static final int NONE = RESULT_FIRST_USER, ANOTHER = RESULT_FIRST_USER + 1;
    private static final int MAIN = 0xff0f0d0c, INK = 0xfff2efed, MID = 0xffc2bab5, DIM = 0xff9a918b, COPPER = 0xffe39468, ON = 0xff2a2522;

    private String who;
    private byte[] question;
    private TextView hint;
    private Button yes;

    protected abstract Rust rust();

    /** What the other app is called, and what it can and can't do with its part. */
    protected abstract String name();

    protected abstract String does();

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        // Nothing may lie over the button that somebody presses.
        if (Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);
        getWindow().setDecorFitsSystemWindows(false);
        setResult(RESULT_CANCELED);
        // Android says who gets the answer. That the app says itself who it is wouldn't do.
        who = getCallingPackage();
        if (!Kin.is(this, who)) {
            refuse();
            return;
        }
        try {
            Intent i = getIntent();
            question = i.getIntExtra("version", 0) == Ask.VERSION ? i.getByteArrayExtra("question") : null;
        } catch (RuntimeException e) {
            question = null;
        }
        if (question == null || question.length != 33) {
            finish();
            return;
        }
        if (Part.choice(this) == Part.ANOTHER || !Part.is(this) || !Part.can(this)) {
            if (!Part.can(this)) Part.drop(this);
            end(Part.choice(this) == Part.ANOTHER ? ANOTHER : NONE);
            return;
        }
        LinearLayout c = page();
        text(c, "Let " + name() + " use your key?", 26, INK, 28);
        text(c, "It gets its own part of your key. " + does(), 15.5f, MID, 10);
        text(c, "The 12 words aren't on this phone, and nobody has to type them.", 15.5f, MID, 10);
        hint = text(c, "", 14, COPPER, 10);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        yes = ends(c, "Not now", this::finish, "Allow", this::allow);
    }

    private void allow() {
        yes.setEnabled(false);
        hint.setText("");
        Part.open(this, rust(), "Let " + name() + " use your key", part -> {
            byte[] answer = Kin.is(this, who) ? rust().run(Rust.ANSWER, Part.both(question, who.getBytes(StandardCharsets.UTF_8)), part) : null;
            java.util.Arrays.fill(part, (byte) 0);
            if (answer == null) {
                finish();
                return;
            }
            setResult(RESULT_OK, new Intent().putExtra("answer", answer));
            // It isn't needed a second time, and what isn't there can't be taken.
            Part.drop(this);
            finish();
        }, why -> {
            if (why == null) {
                end(NONE);
                return;
            }
            yes.setEnabled(true);
            hint.setText(why);
        });
    }

    private void end(int result) {
        setResult(result);
        finish();
    }

    /** Somebody should know if an app tries this. */
    private void refuse() {
        LinearLayout c = page();
        text(c, "Another app asked for your key", 26, INK, 28);
        String is = called();
        text(c, (is == null ? "Android doesn't say which one it was." : "It calls itself \"" + is + "\", and it isn't from the maker of this app.") + " It got nothing.",
            15.5f, MID, 10);
        if (is != null) text(c, "If you don't know it, remove it from your phone.", 15.5f, MID, 10);
        ends(c, null, null, "Close", this::finish);
    }

    /** What an app says about itself can be anything, so only a short piece of plain text is shown. */
    private String called() {
        if (who == null) return null;
        String s = who;
        try {
            ApplicationInfo i = getPackageManager().getApplicationInfo(who, 0);
            s = i.loadLabel(getPackageManager()).toString();
        } catch (PackageManager.NameNotFoundException e) {
            // then the name that Android has for it
        }
        s = s.replaceAll("[^\\p{L}\\p{N}\\p{P} ]", "").replace('"', '\'').strip();
        return s.isEmpty() ? who : s.length() > 40 ? s.substring(0, 40) + "…" : s;
    }

    // -- what the page is made of

    private int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private LinearLayout page() {
        LinearLayout c = new LinearLayout(this);
        c.setOrientation(LinearLayout.VERTICAL);
        c.setPadding(dp(22), dp(18), dp(22), dp(18));
        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        ImageView i = new ImageView(this);
        i.setImageDrawable(getApplicationInfo().loadIcon(getPackageManager()));
        top.addView(i, new LinearLayout.LayoutParams(dp(28), dp(28)));
        TextView t = new TextView(this);
        t.setText(getApplicationInfo().loadLabel(getPackageManager()));
        t.setTextColor(INK);
        t.setTextSize(14);
        t.setPadding(dp(10), 0, 0, 0);
        top.addView(t);
        c.addView(top);
        ScrollView s = new ScrollView(this);
        s.setFillViewport(true);
        s.setBackgroundColor(MAIN);
        s.addView(c);
        s.setOnApplyWindowInsetsListener((v, in) -> {
            var b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(s);
        // It is dark here, also on a phone that is light.
        var bars = getWindow().getInsetsController();
        if (bars != null) bars.setSystemBarsAppearance(0, android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        return c;
    }

    private TextView text(LinearLayout c, String words, float size, int color, int above) {
        TextView t = new TextView(this);
        t.setText(words);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setLineSpacing(0, size > 20 ? 1.1f : 1.28f);
        if (size > 20) t.setAccessibilityHeading(true);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(above);
        c.addView(t, p);
        return t;
    }

    private Button ends(LinearLayout c, String left, Runnable no, String right, Runnable go) {
        c.addView(new View(this), new LinearLayout.LayoutParams(1, dp(20), 1));
        LinearLayout r = new LinearLayout(this);
        r.setGravity(Gravity.CENTER_VERTICAL);
        if (left != null) button(r, left, MID, 0, no);
        r.addView(new View(this), new LinearLayout.LayoutParams(0, 1, 1));
        Button b = button(r, right, MAIN, INK, go);
        c.addView(r);
        return b;
    }

    private Button button(LinearLayout r, String words, int color, int ground, Runnable tap) {
        Button b = new Button(this);
        b.setText(words);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTextColor(color);
        b.setTypeface(Typeface.DEFAULT);
        b.setStateListAnimator(null);
        b.setMinHeight(dp(48));
        b.setPadding(dp(ground == 0 ? 0 : 26), 0, dp(ground == 0 ? 14 : 26), 0);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(ground);
        shape.setCornerRadius(dp(24));
        GradientDrawable mask = new GradientDrawable();
        mask.setColor(MAIN);
        mask.setCornerRadius(dp(24));
        b.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(ground == 0 ? ON : DIM), shape, mask));
        b.setFilterTouchesWhenObscured(true); // Android 11 can't hide what lies over it
        b.setOnClickListener(v -> tap.run());
        r.addView(b);
        return b;
    }
}
