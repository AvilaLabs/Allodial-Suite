package org.avilalabs.allodialkeyboard;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.IntConsumer;
import java.util.function.IntFunction;

/** Switches the keyboard on, and has its settings, what it has learned, and the pages where it is tried out and measured. */
public final class MainActivity extends Activity {
    private static final int SAVE = 7;
    static final String HOME = "home", TRY = "try", LEARNED = "learned", SPEED = "speed", ABOUT = "about";

    Core core;
    private FrameLayout root;
    private String page = HOME;
    private String saves = "";
    private Practice practice;
    private Panel panel;
    private boolean was;
    private Object back;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setDecorFitsSystemWindows(false);
        core = Core.get(this);
        Store.read(this, core);
        Latency.watch(getWindow());
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.main));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            android.graphics.Insets s = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            // With the keyboard in the page itself, that one keeps the room below.
            root.setPadding(s.left, s.top, s.right, panel != null ? 0 : s.bottom);
            if (panel != null) panel.dispatchApplyWindowInsets(in);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        if (b != null) page = b.getString("page", HOME);
        // The page can be named from outside for the tests of a build, and there is nothing secret on any of them that Android would show.
        show(page);
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        b.putString("page", page);
    }

    /** Whoever holds the comma in another app wants the settings, whatever was open here before. */
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getBooleanExtra("keyboard", false)) show(HOME);
    }

    @Override protected void onResume() {
        super.onResume();
        if (page.equals(HOME) && was != ready()) show(HOME);
    }

    @Override public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        // The list of keyboards is a window over this one.
        if (has && page.equals(HOME) && was != ready()) show(HOME);
    }

    @Override protected void onPause() {
        super.onPause();
        if (panel != null) core.leave();
        Store.write(this, core);
    }

    private void backs(boolean on) {
        if (android.os.Build.VERSION.SDK_INT < 33) return;
        if (on && back == null) {
            OnBackInvokedCallback c = () -> show(HOME);
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, c);
            back = c;
        } else if (!on && back != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) back);
            back = null;
        }
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        if (page.equals(HOME)) super.onBackPressed();
        else show(HOME);
    }

    void show(String to) {
        page = to;
        Latency.on = to.equals(SPEED);
        backs(!to.equals(HOME));
        if (panel != null) core.leave();
        panel = null;
        practice = null;
        keep(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED);
        root.removeAllViews();
        View v = switch (to) {
            case TRY -> {
                practice = new Practice(this);
                yield practice.make();
            }
            case LEARNED -> learned();
            case SPEED -> speed();
            case ABOUT -> about();
            default -> home();
        };
        root.addView(v, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        Look.rise(v, 8);
        root.requestApplyInsets();
    }

    private void keep(int state) { getWindow().setSoftInputMode(state | android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE); }

    /** A keyboard in the page, which writes into this field. */
    Panel panel(LinearLayout below, EditText into) {
        panel = new Panel(this, core, () -> show(HOME), null);
        into.setShowSoftInputOnFocus(false);
        // Coming back from another app, Android would put its own keyboard over this one, and nothing here would hear of a touch.
        keep(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
        below.addView(panel, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        return panel;
    }

    private String size = "";

    /** How large the keys were in the page, for the numbers in a file. */
    String keySize() { return panel != null ? size = panel.keys.size() : size; }

    private LinearLayout column(String title, boolean deep) {
        LinearLayout c = Look.column(this);
        int side = Look.dp(this, 22);
        c.setPadding(side, Look.dp(this, 4), side, Look.dp(this, 28));
        // From the first page it leads to whatever was there before, such as the app in which somebody held the comma.
        View b = Look.button(this, R.drawable.i_back, getColor(R.color.ink), "Back", () -> {
            if (deep) show(HOME);
            else moveTaskToBack(true);
        });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(Look.dp(this, 48), Look.dp(this, 48));
        p.leftMargin = -Look.dp(this, 14);
        c.addView(b, p);
        Look.add(c, Look.title(this, title), 4);
        return c;
    }

    // -- the first page

    private InputMethodManager all() { return getSystemService(InputMethodManager.class); }

    private boolean listed() {
        for (InputMethodInfo i : all().getEnabledInputMethodList()) if (i.getPackageName().equals(getPackageName())) return true;
        return false;
    }

    private boolean chosen() {
        String is = Settings.Secure.getString(getContentResolver(), Settings.Secure.DEFAULT_INPUT_METHOD);
        return is != null && is.startsWith(getPackageName() + "/");
    }

    private boolean ready() { return listed() && chosen(); }

    private View home() {
        LinearLayout c = column("Keyboard", false);
        was = ready();
        if (!was) {
            boolean listed = listed();
            Look.add(c, Look.text(this, "This keyboard can't reach the internet. Android itself keeps it from that, since the app never asked to be "
                + "allowed. So what you type stays on this phone.", 16, R.color.mid), 12);
            Look.add(c, Look.text(this, listed ? "Now choose it as the one you write with." : "Android first asks you to switch it on, and warns that a "
                + "keyboard sees everything you type. That is true of every keyboard.", 16, R.color.mid), 10);
            Look.add(c, Look.pill(this, Look.FULL, listed ? "Choose the keyboard" : "Switch it on", () -> {
                if (listed) all().showInputMethodPicker();
                else startActivity(new Intent(Settings.ACTION_INPUT_METHOD_SETTINGS));
            }), 20);
        } else {
            EditText e = Look.field(this, "Try it here", false);
            e.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
            e.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_ENTER_ACTION);
            Look.add(c, e, 18);
        }
        LinearLayout k = Look.card(c, 22);
        Look.line(k, R.drawable.k_keys, "Type twenty sentences", "It learns how your thumbs land, and shows how fast and how exact you are.", null, () -> show(TRY));
        Look.line(k, R.drawable.i_lock, "What it has learned", "Look at it, or delete it.", null, () -> show(LEARNED));

        Look.heading(c, "Writing", 26);
        k = Look.card(c, 0);
        choose(k, "Correct words", Set.correct(this), new String[] {"Never", "Only when it is nearly sure", "Yes"}, i -> Set.put(this, "correct", i));
        flip(k, "Glide over the letters", "Draw a line through the letters of a word.", "glide", true);
        flip(k, "Offer words", "Three of them over the keys. A space takes the one in the middle.", "strip", true);
        flip(k, "Capital letters by themselves", null, "caps", true);
        flip(k, "Two spaces make a period", null, "period", true);
        flip(k, "Learn from what you write", "Never in password fields, never numbers, and never rows of words that could be a key.", "learn", true);

        Look.heading(c, "Keys", 26);
        k = Look.card(c, 0);
        slide(k, "Height", Set.height(this), 80, 130, 5, i -> i + " %", i -> Set.put(this, "height", i));
        choose(k, "Width", Set.hand(this), new String[] {"Full", "For the left hand", "For the right hand"}, i -> Set.put(this, "hand", i));
        flip(k, "Row of digits", "Over the letters, all the time.", "digits", false);
        choose(k, "Money sign", Set.MONEY.indexOf(Set.money(this)), Set.MONEY.split(""), i -> Set.put(this, "money", i));
        flip(k, "Show the key over the finger", null, "preview", true);
        flip(k, "Small signs on the letters", "What you get when you hold one.", "hints", false);
        choose(k, "Color of the ground", Math.min(Set.tint(this), Tone.names().length - 1), Tone.names(), i -> Set.put(this, "tint", i));
        slide(k, "Buzz", Set.buzz(this) < 0 ? -10 : Set.buzz(this), -10, 100, 10, i -> i < 0 ? "As the phone does" : i == 0 ? "None" : i + " %", i -> {
            Set.put(this, "buzz", i < 0 ? -1 : i);
            Buzz.press(root);
        });
        flip(k, "Sound", null, "sound", false);
        slide(k, "Hold a key for", Set.hold(this), 150, 600, 50, i -> i + " ms", i -> Set.put(this, "hold", i));

        k = Look.card(c, 26);
        Look.line(k, R.drawable.i_info, "About", "Version 0.0.1, and where its words are from.", null, () -> show(ABOUT));
        return Look.scroll(c);
    }

    private void flip(LinearLayout k, String words, String more, String what, boolean or) {
        Toggle.line(k, 0, words, more, Set.all(this).getBoolean(what, or), is -> Set.put(this, what, is));
    }

    private void choose(LinearLayout k, String words, int is, String[] names, IntConsumer then) {
        int[] now = {is};
        TextView[] says = new TextView[1];
        LinearLayout l = Look.line(k, 0, words, names[is], null, () -> {
            now[0] = (now[0] + 1) % names.length;
            then.accept(now[0]);
            says[0].setText(names[now[0]]);
            Look.tick(says[0]);
        });
        says[0] = (TextView) ((LinearLayout) l.getChildAt(0)).getChildAt(1);
    }

    private void slide(LinearLayout k, String words, int is, int from, int to, int step, IntFunction<String> name, IntConsumer then) {
        LinearLayout l = Look.line(k, 0, words, name.apply(is), null, null);
        LinearLayout in = (LinearLayout) l.getChildAt(0);
        TextView says = (TextView) in.getChildAt(1);
        SeekBar s = new SeekBar(this);
        s.setMax((to - from) / step);
        s.setProgress((is - from) / step);
        s.setContentDescription(words);
        s.setPadding(Look.dp(this, 10), Look.dp(this, 10), Look.dp(this, 10), Look.dp(this, 6));
        s.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar b, int p, boolean user) {
                if (!user) return;
                says.setText(name.apply(from + p * step));
                then.accept(from + p * step);
            }

            @Override public void onStartTrackingTouch(SeekBar b) { }

            @Override public void onStopTrackingTouch(SeekBar b) { }
        });
        in.addView(s, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
    }

    // -- what it has learned

    private View learned() {
        LinearLayout c = column("What it has learned", true);
        // Opened before the file was read, it would say that there is nothing.
        if (Store.busy()) c.postDelayed(() -> {
            if (c.isAttachedToWindow()) show(LEARNED);
        }, 150);
        Look.add(c, Look.text(this, "All of this is in one sealed file on this phone. Only this phone's key store can work out the key to it.", 16,
            R.color.mid), 12);
        if (!Store.fine()) Look.add(c, Look.text(this, "The file can't be opened, so nothing is learned now. If you delete it, it begins anew.", 16, R.color.red), 10);
        if (Set.all(this).getInt("falls", 0) > 3) Look.add(c, Look.text(this, "The keyboard stopped several times in a row, so it goes on without this. "
            + "Delete it to begin anew.", 16, R.color.red), 10);
        String[] all = core.own().split("\n");
        int touches = 0, pairs = 0, used = 0;
        for (String l : all) {
            if (l.startsWith("touch ")) touches += Math.round(Float.parseFloat(l.split(" ")[2]));
            if (l.startsWith("pair ")) pairs++;
            if (l.startsWith("used ")) used++;
        }
        LinearLayout k = Look.card(c, 18);
        Look.line(k, 0, "Where your fingers land", touches == 0 ? "Nothing yet" : "From " + touches + " touches", null, null);
        Look.line(k, 0, "Words you use", used + " of them, and " + pairs + " pairs of words that follow each other", null, () -> all(all));
        String[] own = core.list();
        Look.heading(c, own.length == 0 ? "Words of your own" : "Words of your own, press one to forget it", 26);
        k = Look.card(c, 0);
        if (own.length == 0) Look.line(k, 0, "None yet", "A name or another word that the keyboard doesn't know is kept once you used it twice.", null, null);
        for (String l : own) {
            String[] t = l.split("\t");
            boolean kept = t[0].startsWith("+");
            int n = Math.round(Float.parseFloat(t[0].substring(kept ? 1 : 0)));
            Look.line(k, 0, t[1], (n == 1 ? "Once" : n + " times") + (kept ? ", and you wanted it like this" : ""), null, () -> {
                core.forget(t[1]);
                Store.write(this, core);
                show(LEARNED);
            });
        }
        TextView[] d = new TextView[1];
        d[0] = Look.pill(this, Look.SOFT, "Delete all of it", () -> {
            if (d[0].getText().toString().startsWith("Delete")) {
                d[0].setText("Press again, it can't be undone");
                d[0].setTextColor(getColor(R.color.red));
            } else {
                Store.delete(this, core);
                show(LEARNED);
            }
        });
        Look.add(c, d[0], 26);
        return Look.scroll(c);
    }

    /** The whole file as it is, for whoever wants to know exactly. */
    private void all(String[] lines) {
        LinearLayout c = column("The whole file", true);
        TextView t = Look.text(this, String.join("\n", lines), 13, R.color.mid);
        t.setTextIsSelectable(true);
        Look.add(c, t, 14);
        root.removeAllViews();
        root.addView(Look.scroll(c));
    }

    // -- how fast it is on this phone

    private View speed() {
        LinearLayout all = Look.column(this), c = column("From the touch to the frame", true);
        TextView said = Look.add(c, Look.text(this, Latency.said(), 17, R.color.ink), 14);
        EditText e = Look.field(this, "Type here", false);
        Look.add(c, e, 18);
        Look.add(c, Look.text(this, "This counts from when the screen reported the finger until the frame was handed over. The screen itself needs about one "
            + "frame more, which no app can see.", 14, R.color.dim), 12);
        LinearLayout r = Look.row(this);
        Look.add(r, Look.pill(this, Look.SOFT, "Start again", () -> {
            Latency.clear();
            said.setText(Latency.said());
        }), 0, LayoutParams.WRAP_CONTENT, 0);
        Look.add(c, r, 14);
        all.addView(Look.scroll(c), new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1));
        Panel p = panel(all, e);
        android.view.inputmethod.EditorInfo i = new android.view.inputmethod.EditorInfo();
        e.requestFocus();
        android.view.inputmethod.InputConnection to = e.onCreateInputConnection(i);
        i.setInitialSurroundingText(e.getText());
        p.start(to, i, false);
        Runnable[] again = new Runnable[1];
        again[0] = () -> {
            if (!page.equals(SPEED)) return;
            said.setText(Latency.said());
            said.postDelayed(again[0], 500);
        };
        said.postDelayed(again[0], 500);
        return all;
    }

    // -- about

    private View about() {
        LinearLayout c = column("About", true);
        Look.add(c, Look.text(this, "Allodial Keyboard is free software under the AGPL, version 3 or later. It has no permission to use the internet.", 16,
            R.color.mid), 12);
        LinearLayout k = Look.card(c, 18);
        Look.line(k, 0, "Words and how often they are used", "From the word list of the Android Open Source Project, Apache License 2.0", null, null);
        Look.line(k, 0, "Which words follow each other", "Counted in sentences from Tatoeba (CC BY 2.0 FR), Common Voice (CC0), Taskmaster by Google "
            + "(CC BY 4.0) and MASC by the American National Corpus (free to use). Only the counts are in the app.", null, null);
        Look.line(k, 0, "Emoji and their names", "From Unicode and its CLDR, Unicode License 3", null, null);
        Look.line(k, 0, "The font", "Inter, SIL Open Font License 1.1", null, null);
        TextView v = Look.add(c, Look.text(this, "Version 0.0.1", 14, R.color.dim), 22);
        v.setGravity(Gravity.CENTER);
        v.setMinHeight(Look.dp(this, 48));
        // Only for whoever is told about it
        v.setOnLongClickListener(x -> {
            show(SPEED);
            return true;
        });
        for (String f : new String[] {"LICENSE", "apache-LICENSE.txt", "inter-LICENSE.txt", "unicode-LICENSE.txt"}) {
            Look.add(c, Look.pill(this, Look.PLAIN, switch (f) {
                case "LICENSE" -> "The AGPL";
                case "apache-LICENSE.txt" -> "The Apache License";
                case "inter-LICENSE.txt" -> "The Open Font License";
                default -> "The Unicode License";
            }, () -> license(f)), 2);
        }
        return Look.scroll(c);
    }

    private void license(String f) {
        LinearLayout c = column("License", true);
        try (InputStream in = getAssets().open("licenses/" + f)) {
            Look.add(c, Look.text(this, new String(in.readAllBytes(), StandardCharsets.UTF_8), 13, R.color.mid), 14);
        } catch (IOException e) {
            Look.add(c, Look.text(this, "It isn't in this build.", 15, R.color.mid), 14);
        }
        root.removeAllViews();
        root.addView(Look.scroll(c));
    }

    // -- a file that somebody asked for

    void save(String name, String text) {
        saves = text;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("text/plain").putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(i, SAVE);
    }

    @Override protected void onActivityResult(int what, int how, Intent data) {
        super.onActivityResult(what, how, data);
        Uri to = data == null ? null : data.getData();
        if (what != SAVE || how != RESULT_OK || to == null) return;
        try (OutputStream o = getContentResolver().openOutputStream(to, "wt")) {
            if (o != null) o.write(saves.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            android.widget.Toast.makeText(this, "The file couldn't be written.", android.widget.Toast.LENGTH_LONG).show();
        }
        saves = "";
    }
}
