package org.avilalabs.allodialkeyboard;

import android.content.Context;
import android.graphics.Insets;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.widget.EditText;

/**
 * The keyboard for an app that has it in its own window, so that Android doesn't have to know of it. What it learns lies in the storage of that
 * app and is sealed there in the same way.
 */
public final class Inside {
    private static boolean counted;
    private final Context on;
    private final Core core;
    private final Panel panel;
    private static boolean learned = true;

    /** `settings` and `phones` are what somebody gets who holds the comma: the settings, and the keyboard of the phone. */
    public Inside(Context on, Runnable settings, Runnable phones) {
        this.on = on;
        core = Core.get(on);
        panel = new Panel(on, core, settings, phones);
        read();
    }

    /**
     * What was learned is the only thing that differs from one phone to another. If the app fell over three times in a row soon after it was read, it is
     * left alone, so that nobody is kept out of the app by it.
     */
    private void read() {
        if (!counted) {
            int falls = Set.all(on).getInt("falls", 0);
            learned = falls < 3;
            Set.all(on).edit().putInt("falls", falls + 1).commit();
            panel.postDelayed(this::stands, 10_000);
        }
        counted = true;
        if (learned) Store.read(on, core);
    }

    private void stands() { if (learned) Set.put(on, "falls", 0); }

    public View view() { return panel; }

    /** Writes into this field from now on. `learn` is false if nothing of it may be kept. */
    public void start(EditText into, boolean learn) {
        EditorInfo i = new EditorInfo();
        InputConnection to = into.onCreateInputConnection(i);
        if (to == null) return;
        int never = EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
        i.imeOptions = learn ? i.imeOptions & ~never : i.imeOptions | never;
        if (learned) Store.read(on, core);
        panel.typist.near = into::getText;
        panel.start(to, i, false);
    }

    /** Something changed in the field. */
    public void same() { if (!panel.searching()) panel.typist.same(); }

    public void leave() {
        panel.leave();
        save();
    }

    /** The app is left. It didn't fall over. */
    public void save() {
        stands();
        if (learned) Store.write(on, core);
    }

    /** Closes the emoji or their search. False if none were open. */
    public boolean back() { return panel.back(); }

    public void bars(Insets b) { panel.bars(b); }

    // -- what can be set, by the names in Set

    public static boolean is(Context c, String what, boolean or) { return Set.all(c).getBoolean(what, or); }

    public static int number(Context c, String what, int or) { return Set.all(c).getInt(what, or); }

    public static void put(Context c, String what, boolean is) { Set.put(c, what, is); }

    public static void put(Context c, String what, int is) { Set.put(c, what, is); }

    /** The signs of money to choose from as "money", the first of them ₿. */
    public static String[] money() { return Set.MONEY.split(""); }

    public static boolean bitcoin(Context c) { return Set.money(c) == '₿'; }

    public static String[] grounds() { return Tone.names(); }

    public void buzz() { Buzz.press(panel); }

    // -- what it has learned

    /** Everything, a line for each thing, as it is in the file. */
    public String all() { return core.own(); }

    /** The words that only this person has: how often, a tab, and the word. A plus in front says that it was wanted like this. */
    public String[] words() { return core.list(); }

    public void forget(String word) {
        core.forget(word);
        save();
    }

    public void delete() {
        learned = true;
        Store.delete(on, core);
    }

    /** The file is being read or deleted. */
    public boolean busy() { return Store.busy(); }

    /** False if the file can't be opened. Then nothing is learned until it is deleted. */
    public boolean fine() { return Store.fine() && learned; }
}
