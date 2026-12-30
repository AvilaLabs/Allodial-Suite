package org.avilalabs.allodialmessages;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Settings.Secure;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.UnderlineSpan;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayDeque;

/** The keyboard for the whole phone: a try of it, the question whether it is wanted in other apps too, and what has to be done in Android for that. */
final class Offer extends Page {
    static final int TRY = 0, OTHER = 1, STEPS = 2, DONE = 3;
    private static final int ABOUT = 4;
    /** The separate app. */
    private static final String APART = "org.avilalabs.allodialkeyboard";

    private final ArrayDeque<Integer> steps = new ArrayDeque<>();
    private final Layer layer = this::back;
    private FrameLayout all;
    /** Where the keyboard is wanted when the page has arrived. */
    private Field field;
    /** What spread() said when the steps were drawn last. */
    private int shown;

    Offer(MainActivity on) { this(on, on.board.ours() ? TRY : OTHER); }

    Offer(MainActivity on, int first) {
        super(on);
        steps.push(first);
    }

    /** False for somebody whose phone types with it already. */
    static boolean wanted(MainActivity on) { return spread(on) != 2 && !current(on).startsWith(APART + "/"); }

    /** 0 not at all, 1 Android allows it, 2 it is the one of the whole phone. */
    static int spread(MainActivity on) {
        boolean may = false;
        for (InputMethodInfo i : on.getSystemService(InputMethodManager.class).getEnabledInputMethodList())
            may |= i.getPackageName().equals(on.getPackageName());
        return !may ? 0 : current(on).startsWith(on.getPackageName() + "/") ? 2 : 1;
    }

    private static String current(MainActivity on) {
        String is = Secure.getString(on.getContentResolver(), Secure.DEFAULT_INPUT_METHOD);
        return is == null ? "" : is;
    }

    /** The name of the keyboard that the phone types with, as Android has it. */
    static String name(MainActivity on) {
        String is = current(on);
        for (InputMethodInfo i : on.getSystemService(InputMethodManager.class).getEnabledInputMethodList())
            if (i.getId().equals(is)) return i.loadLabel(on.getPackageManager()).toString();
        return "Another keyboard";
    }

    /** Until it is switched on, Android doesn't list it anywhere. */
    static void listed(MainActivity on, boolean is) {
        on.getPackageManager().setComponentEnabledSetting(new ComponentName(on, "org.avilalabs.allodialkeyboard.Service"),
            is ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DEFAULT, PackageManager.DONT_KILL_APP);
    }

    static void androids(MainActivity on) { on.startActivity(new Intent(android.provider.Settings.ACTION_INPUT_METHOD_SETTINGS)); }

    @Override String tag() {
        return switch (steps.peek()) {
            case TRY -> "offer-try";
            case OTHER, ABOUT -> "offer-other";
            case STEPS -> "offer-steps";
            default -> "offer-done";
        };
    }

    @Override Layer layer() { return steps.size() > 1 ? layer : null; }

    @Override View make() {
        all = new FrameLayout(on);
        show(0);
        return all;
    }

    @Override void settled() {
        if (field == null) return;
        on.showKeys(field);
        field = null;
    }

    @Override void gone() { undo(); }

    /** It was switched on only for this, and this wasn't finished. */
    private void undo() {
        if (!on.kept("keyboard-on", false)) return;
        if (spread(on) != 2) listed(on, false);
        on.keep("keyboard-on", false);
    }

    /** Android's own pages can have changed something. */
    void fresh() {
        if (steps.peek() != STEPS) return;
        int is = spread(on);
        if (is == 2) {
            on.keep("keyboard-on", false);
            steps.clear();
            steps.push(DONE);
            next(18);
        } else if (is != shown) show(0);
    }

    // -- from step to step

    private void go(int step) {
        steps.push(step);
        next(18);
    }

    private void back() {
        if (steps.size() < 2) return;
        if (steps.pop() == STEPS) undo();
        next(-18);
    }

    private void next(float from) {
        show(from);
        on.arm();
        settled();
    }

    private void end() { on.pop(); }

    private void show(float from) {
        on.hideKeys();
        field = null;
        LinearLayout c, bar = Look.column(on);
        int side = Look.dp(on, 22);
        bar.setPadding(side, 0, side, Look.dp(on, 18));
        switch (steps.peek()) {
            case TRY -> c = tried(bar);
            case OTHER -> c = other(bar);
            case STEPS -> c = todo(bar);
            case ABOUT -> c = about();
            default -> c = done(bar);
        }
        LinearLayout page = Look.column(on);
        ScrollView s = Start.goesOn(Look.scroll(c));
        page.addView(s, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        page.addView(bar);
        all.removeAllViews();
        all.addView(page);
        if (from != 0 && Look.moves()) {
            page.setAlpha(0);
            page.setTranslationX(Look.dp(on, from));
            page.animate().alpha(1).translationX(0).setDuration(220).setInterpolator(Look.EASE);
        }
    }

    private boolean small() { return on.getResources().getDisplayMetrics().heightPixels / on.getResources().getDisplayMetrics().density <= 700; }

    /** A field of which nothing is learned. */
    private Field write(LinearLayout c) {
        Field e = (Field) Look.field(on, "Write something", false);
        e.learns = () -> false;
        field = e;
        return Look.add(c, e, 16);
    }

    /** "Not now" and the way on. With large letters the first takes two lines, so that the other has the room. */
    private void ends(LinearLayout bar, String words, Runnable next) {
        TextView n = Start.ends(bar, "Not now", this::end, words, next);
        if (n == null || on.getResources().getConfiguration().fontScale < 1.5f) return;
        TextView no = (TextView) ((LinearLayout) bar.getChildAt(bar.getChildCount() - 1)).getChildAt(0);
        no.setMaxWidth(on.getResources().getDisplayMetrics().widthPixels / 3);
        n.setPadding(Look.dp(on, 10), n.getPaddingTop(), Look.dp(on, 10), n.getPaddingBottom());
    }

    // -- the pages

    private LinearLayout tried(LinearLayout bar) {
        LinearLayout c = Start.page(on, false, false);
        Start.title(c, "Try the keyboard", 28, small());
        Start.text(c, "You have it in Messages already. Write anything you like. It isn't sent, saved or learned.", small());
        Field e = write(c);
        TextView hint = Look.add(c, Look.text(on, "Glide from letter to letter to write a whole word.", 14, R.color.dim), 8);
        hint.setPadding(Look.dp(on, 4), 0, 0, 0);
        hint.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        e.addTextChangedListener(new android.text.TextWatcher() {
            private boolean told;

            @Override public void beforeTextChanged(CharSequence x, int a, int b, int n) { }

            @Override public void onTextChanged(CharSequence x, int at, int before, int now) {
                // Only a glide puts several letters where there was nothing.
                boolean glided = before == 0 && now > 1 && x.subSequence(at, at + now).chars().allMatch(Character::isLetter);
                String is = x.toString().trim();
                int words = is.isEmpty() ? 0 : is.split("\\s+").length;
                if (told || !glided && (words < 4 || words == 4 && !Character.isWhitespace(x.charAt(x.length() - 1)))) return;
                told = true;
                hint.setText("₿ has its own key behind ?123. Hold it for $ and other currencies.");
            }

            @Override public void afterTextChanged(android.text.Editable x) { }
        });
        ends(bar, "Next", () -> go(OTHER));
        return c;
    }

    private boolean apart() {
        try {
            on.getPackageManager().getPackageInfo(APART, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private LinearLayout other(LinearLayout bar) {
        LinearLayout c = Start.page(on, false, false);
        boolean small = small(), apart = apart();
        ImageView art = new ImageView(on);
        art.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        art.setImageDrawable(on.getDrawable(R.drawable.keyboard_art));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Look.dp(on, small ? 84 : 118));
        p.topMargin = Look.dp(on, 14);
        c.addView(art, p);
        Start.title(c, "Use it in your other apps too?", 16, small);
        Start.text(c, apart ? "The separate app Allodial Keyboard does that. It never asked Android for access to the internet, so Android gives it none."
            : "It can be the keyboard of your whole phone. It sends nothing of what you type.", small);
        String link = "What it does with what you type";
        var learns = new SpannableStringBuilder("It learns the words you use. They stay in an encrypted file on this phone, and you can read or delete them. " + link);
        learns.setSpan(new UnderlineSpan(), learns.length() - link.length(), learns.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        Start.text(c, "", small);
        TextView t = (TextView) c.getChildAt(c.getChildCount() - 1);
        t.setText(learns);
        t.setOnClickListener(v -> go(ABOUT));
        t.setAccessibilityDelegate(Look.BUTTON);
        Start.text(c, "It knows only English so far, and it has no voice typing and no GIFs. You can always go back to your phone's own keyboard.", small);
        c.addView(new View(on), new LinearLayout.LayoutParams(1, Look.dp(on, 8)));
        if (apart) Start.way(c, "Use Allodial Keyboard", "The separate app, without access to the internet", small, this::theirs);
        Start.way(c, "Use the one in Messages", apart
            ? "Nothing to install. But Messages can use the internet, so here you rely on us and not on Android"
            : "Nothing to install. Messages can use the internet, so here you rely on us and not on Android.", small, () -> go(STEPS));
        ends(bar, null, null);
        return c;
    }

    /** The separate app has its own way to become the keyboard. */
    private void theirs() {
        Intent i = on.getPackageManager().getLaunchIntentForPackage(APART);
        if (i == null) return;
        end();
        on.startActivity(i);
    }

    private LinearLayout column(String title) {
        LinearLayout c = plain(title);
        c.setPadding(c.getPaddingLeft(), c.getPaddingTop(), c.getPaddingRight(), Look.dp(on, 18));
        return c;
    }

    private LinearLayout todo(LinearLayout bar) {
        shown = spread(on);
        boolean allowed = shown > 0;
        LinearLayout c = column("Two things to do in Android");
        say(c, "No app can do them for you.", 12);
        step(c, 1, "Allow the keyboard", "Turn on Allodial Keyboard in the list. Android then warns you that it may collect all the text you type, passwords too. "
            + "It says so for every keyboard you add, and it's right to. Allow only one that you trust.", !allowed, allowed, 24);
        step(c, 2, "Choose it", "Android shows your keyboards. Press Allodial Keyboard.", allowed, false, 22);
        ends(bar, allowed ? "Choose it" : "Open Android's list", () -> {
            if (spread(on) > 0) {
                on.board.pick();
                return;
            }
            on.keep("keyboard-on", true);
            listed(on, true);
            androids(on);
        });
        return c;
    }

    private void step(LinearLayout c, int n, String words, String more, boolean active, boolean done, int above) {
        LinearLayout r = Look.row(on);
        r.setGravity(Gravity.TOP);
        int size = Look.dp(on, 30);
        View mark;
        if (done) {
            ImageView i = Look.small(on, R.drawable.i_check, R.color.on_accent);
            i.setScaleType(ImageView.ScaleType.CENTER);
            i.setContentDescription("Done");
            i.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            mark = i;
        } else {
            TextView t = Look.text(on, "" + n, 13, R.color.dim);
            t.setGravity(Gravity.CENTER);
            mark = t;
        }
        mark.setBackground(Look.round(on.getColor(done ? R.color.accent : R.color.on), size));
        r.addView(mark, new LinearLayout.LayoutParams(size, size));
        LinearLayout t = Look.column(on);
        t.setPadding(Look.dp(on, 18), Look.dp(on, 2), 0, 0);
        Look.add(t, Look.weight(Look.text(on, words, 16, active || done ? R.color.ink : R.color.dim), 550), 0);
        Look.add(t, Look.text(on, more, 14, active || done ? R.color.mid : R.color.dim), 4);
        Look.add(r, t, 0, 0, 1);
        Look.add(c, r, above);
    }

    private LinearLayout done(LinearLayout bar) {
        LinearLayout c = column("Your phone types with it now");
        say(c, "If you want the other one back, open Messages, then Settings, then Keyboard, and press “Use another keyboard”.", 12);
        write(c);
        Start.ends(bar, null, null, "Done", this::end);
        return c;
    }

    private LinearLayout about() {
        boolean apart = apart();
        LinearLayout c = column("What it does with what you type");
        part(c, "The internet", apart
            ? "The app has no permission to use it, and Android enforces that. You can check it in Android's settings, among the permissions of the app. Look again "
                + "after an update, because Android doesn't ask you about this one."
            : "The keyboard sends nothing of what you type. But it is part of Messages, and Messages can use the internet, so here you rely on us and not on Android.");
        part(c, "What it keeps", "The words you use, which ones follow each other, where your fingers land, and the emoji you used lately. They are in one "
            + "encrypted file that other apps can't open and that is left out of backups.");
        part(c, "What it never learns", "What you type in a password field, anything with a digit in it, and rows of words that could be a key. An app can also ask "
            + "it not to learn, as private tabs do.");
        part(c, "Deleting it", (apart ? "Open Allodial Keyboard" : "Open Messages, then Settings, then Keyboard,")
            + " and press “What it has learned”. You can forget single words, turn learning off or delete everything.");
        part(c, "What you have to trust", "Every keyboard sees what you type, and Android can't keep an app from handing something to another app. This one "
            + "doesn't. Its source code is public, but nobody outside the project has reviewed it yet.");
        return c;
    }

    private void part(LinearLayout c, String title, String words) {
        Look.add(c, Look.weight(Look.text(on, title, 16, R.color.ink), 550), 22).setAccessibilityHeading(true);
        say(c, words, 6);
    }
}
