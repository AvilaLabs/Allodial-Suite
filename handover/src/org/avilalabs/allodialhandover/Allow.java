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
import android.widget.Switch;
import android.widget.TextView;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * The page where somebody allows another app its part of the key, or to show the same people. Each app has one of its own with the name
 * `Give`. Any app can open it, but Android says which one did, and only one from the same maker gets anything.
 *
 * It has the colors of Allodial Key (web/keymark.css), in light surroundings too.
 */
public abstract class Allow extends Activity {
    static final int NONE = RESULT_FIRST_USER, ANOTHER = RESULT_FIRST_USER + 1, UPDATE = RESULT_FIRST_USER + 2;
    private static final int MAIN = 0xff0f0d0c, INK = 0xfff2efed, MID = 0xffc2bab5, DIM = 0xff9a918b, COPPER = 0xffe39468, ON = 0xff2a2522;

    private String who;
    private byte[] question;
    private TextView hint;
    private Button yes;
    private Switch people;

    protected abstract Rust rust();

    /** All that somebody can do with the part for an app. Whatever a part can do more than before has to be said here first. */
    private static String does(String app) {
        return switch (app) {
            case Kin.DRIVE -> "With that it can open and change your files in Drive, and share as you. It can't read your messages.";
            case Kin.PAY -> "With that it can spend what you have in Pay, and talk to people as you there. It can't open your files or read your messages.";
            default -> "With that it can write and answer as you in Messages. It can't open your files.";
        };
    }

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
        int version = 0;
        boolean have = false;
        byte[] theirs = null;
        try {
            Intent i = getIntent();
            version = i.getIntExtra("version", 0);
            have = i.getBooleanExtra("have", false);
            question = i.getByteArrayExtra("question");
            theirs = i.getByteArrayExtra("people");
        } catch (RuntimeException e) {
            // Something in it that this app doesn't know, and what was read by then is judged below.
        }
        if (version != Ask.VERSION) end(UPDATE);
        else if (have) {
            // It has a key, so nobody needs what is kept for it. If this app has one too, the same goes for what is kept there.
            Part.drop(this, who);
            if (Part.isOpen(this)) setResult(RESULT_OK);
            finish();
        } else if (question != null && question.length == 33) part(theirs != null);
        else if (question == null && theirs != null && theirs.length == 8) people(theirs);
        else finish();
    }

    /** `too` is whether the app that asks knows about showing the same people. With its part it has the same key, so there is no mark to compare. */
    private void part(boolean too) {
        if (Part.choice(this, who) == Part.ANOTHER || !Part.is(this, who) || !Part.can(this)) {
            if (!Part.can(this)) Part.drop(this, who);
            end(Part.choice(this, who) == Part.ANOTHER ? ANOTHER : NONE);
            return;
        }
        String name = Kin.called(who);
        LinearLayout c = page();
        text(c, "Let " + name + " use your key?", 26, INK, 28);
        text(c, "It gets its own part of your key. " + does(who), 15.5f, MID, 10);
        text(c, "It can also show people that you are the same person in our other apps.", 15.5f, MID, 10);
        text(c, "The 12 words aren't on this phone, and nobody has to type them.", 15.5f, MID, 10);
        if (too && Same.shown(this)) {
            people = new Switch(this);
            people.setText("Both show the same people");
            people.setTextSize(15.5f);
            people.setTextColor(INK);
            people.setChecked(true);
            people.setMinHeight(dp(48));
            people.setThumbTintList(android.content.res.ColorStateList.valueOf(INK));
            people.setTrackTintList(new android.content.res.ColorStateList(new int[][] {{android.R.attr.state_checked}, {}}, new int[] {COPPER, DIM}));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            p.topMargin = dp(18);
            c.addView(people, p);
            text(c, shares(name), 14, DIM, 2);
        }
        hint = text(c, "", 14, COPPER, 10);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        yes = ends(c, "Not now", this::finish, "Allow", this::allow);
    }

    private String shares(String name) {
        return "Whoever you add in " + Kin.called(getPackageName()) + " shows up in " + name + ", and the other way round. You can turn it off in the settings of either app.";
    }

    /** The other app has a key already. Only with the same one are they the same people. */
    private void people(byte[] theirs) {
        byte[] ours = Same.mark(this);
        if (ours == null || !Same.shown(this)) {
            end(NONE);
            return;
        }
        String name = Kin.called(who), here = Kin.called(getPackageName());
        LinearLayout c = page();
        if (!Arrays.equals(ours, theirs)) {
            setResult(ANOTHER);
            text(c, name + " has another key", 26, INK, 28);
            text(c, "Nobody can tell that the two keys belong to one person, so " + here + " and " + name + " keep their people apart. Nothing was changed.", 15.5f, MID, 10);
            ends(c, null, null, "Close", this::finish);
            return;
        }
        text(c, "Show the same people in " + here + " and " + name + "?", 26, INK, 28);
        text(c, shares(name), 15.5f, MID, 10);
        ends(c, "Not now", this::finish, "Allow", () -> {
            if (Kin.is(this, who)) {
                Same.set(this, who, true);
                setResult(RESULT_OK);
            }
            finish();
        });
    }

    private void allow() {
        yes.setEnabled(false);
        hint.setText("");
        boolean same = people != null && people.isChecked();
        Part.open(this, who, rust(), "Let " + Kin.called(who) + " use your key", part -> {
            byte[] answer = Kin.is(this, who) ? rust().run(Rust.ANSWER, Part.both(question, who.getBytes(StandardCharsets.UTF_8)), part) : null;
            Arrays.fill(part, (byte) 0);
            if (answer == null) {
                finish();
                return;
            }
            setResult(RESULT_OK, new Intent().putExtra("answer", answer).putExtra("people", same));
            Same.set(this, who, same);
            // It isn't needed a second time, and what isn't there can't be taken.
            Part.drop(this, who);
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
